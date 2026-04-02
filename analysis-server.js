#!/usr/bin/env node
/**
 * Ravi's BS Meter — Analysis Server
 *
 * Serves the interactive dashboard and runs full 4-framework analysis
 * using Azure OpenAI with DefaultAzureCredential.
 *
 * Configuration (environment variables):
 *   AZURE_OPENAI_ENDPOINT    Azure OpenAI endpoint URL (required)
 *   AZURE_OPENAI_DEPLOYMENT  Model deployment name (default: gpt-4o)
 *   AZURE_OPENAI_API_VERSION API version (default: 2024-12-01-preview)
 *   PORT                     Server port (default: 3456)
 *   DATA_DIR                 Optional directory containing customer data CSVs
 *
 * Usage:
 *   node analysis-server.js
 *   → http://localhost:3456
 *
 * Endpoints:
 *   GET  /              Serves the latest dashboard HTML
 *   POST /api/analyze   Runs full analysis via Azure OpenAI → regenerates dashboard
 *   GET  /api/status    Returns current analysis status
 *   GET  /api/progress  Returns analysis progress (for polling)
 *   POST /api/refresh   Regenerates dashboard from latest analysis JSON
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { DefaultAzureCredential } = require('@azure/identity');
const fetch = require('node-fetch');

// ── Config ──────────────────────────────────────────────────────────────────
const PORT = parseInt(process.env.PORT || '3456', 10);
const BASE = __dirname;
const OUTPUT_DIR = path.join(BASE, 'analysis_output');
const IDEA_FILE = path.join(OUTPUT_DIR, 'idea-input.json');

const AOAI_ENDPOINT = process.env.AZURE_OPENAI_ENDPOINT || '';
const AOAI_DEPLOYMENT = process.env.AZURE_OPENAI_DEPLOYMENT || 'gpt-4o';
const AOAI_API_VERSION = process.env.AZURE_OPENAI_API_VERSION || '2024-12-01-preview';
const AOAI_SCOPE = 'https://cognitiveservices.azure.com/.default';

// Optional customer data sources
const DATA_DIR = process.env.DATA_DIR || '';
const MSX_FILE = DATA_DIR ? path.join(DATA_DIR, 'msx', 'msx-latest.json') : '';
const WORKIQ_FILE = DATA_DIR ? path.join(DATA_DIR, 'workiq', 'workiq-latest.json') : '';
const ACC_CSV = process.env.ACCOUNT_CSV || '';

// ── Azure credential (singleton) ────────────────────────────────────────────
const credential = new DefaultAzureCredential();
let cachedToken = null;

async function getToken() {
  if (cachedToken && cachedToken.expiresOnTimestamp > Date.now() + 60000) {
    return cachedToken.token;
  }
  cachedToken = await credential.getToken(AOAI_SCOPE);
  return cachedToken.token;
}

// ── CSV Parser ──────────────────────────────────────────────────────────────
function parseCSVLine(line) {
  const result = [];
  let current = '', inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') inQuotes = !inQuotes;
    else if (line[i] === ',' && !inQuotes) { result.push(current); current = ''; }
    else current += line[i];
  }
  result.push(current);
  return result;
}
function parseCSV(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const headers = parseCSVLine(lines[0]);
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const cols = parseCSVLine(lines[i]);
    const row = {};
    headers.forEach((h, idx) => { row[h.trim()] = (cols[idx] || '').trim(); });
    rows.push(row);
  }
  return rows;
}

// ── Load account names for customer matching (optional) ─────────────────────
let accountNames = [];
try {
  if (ACC_CSV && fs.existsSync(ACC_CSV)) {
    accountNames = parseCSV(fs.readFileSync(ACC_CSV, 'utf-8'))
      .map(r => r.Name || r.name || r.Account || r.account)
      .filter(Boolean);
    console.log(`  📋 Account list loaded: ${accountNames.length} accounts`);
  }
} catch (e) { /* Account list not available — that's fine */ }

// ── Match customer names in idea text ───────────────────────────────────────
function findCustomerContext(ideaText) {
  if (accountNames.length === 0) return '';
  const lower = ideaText.toLowerCase();
  const matched = accountNames.filter(n => lower.includes(n.toLowerCase()));
  if (matched.length === 0) return '';

  let context = '\n\n--- CUSTOMER CONTEXT (use this data in your analysis) ---\n';
  let msxData = null;
  try { if (MSX_FILE && fs.existsSync(MSX_FILE)) msxData = JSON.parse(fs.readFileSync(MSX_FILE, 'utf-8')); } catch (e) {}
  let wiqData = null;
  try { if (WORKIQ_FILE && fs.existsSync(WORKIQ_FILE)) wiqData = JSON.parse(fs.readFileSync(WORKIQ_FILE, 'utf-8')); } catch (e) {}

  for (const name of matched) {
    context += `\n### ${name}\n`;
    if (msxData && msxData.accounts && msxData.accounts[name]) {
      const m = msxData.accounts[name];
      const opps = m.opportunities || {};
      const miles = m.milestones || {};
      context += `**Pipeline:** ${opps.count || 0} opportunities, $${((opps.totalValue || 0) / 1e6).toFixed(1)}M\n`;
      if (opps.items) {
        opps.items.slice(0, 5).forEach(o => {
          context += `  - ${o.name}: $${((o.value || 0) / 1e6).toFixed(1)}M (${o.stage}, ${o.forecast})\n`;
        });
      }
      context += `**Milestones:** ${miles.total || 0} total, ${miles.onTrack || 0} on-track, ${miles.atRisk || 0} at-risk, ${miles.blocked || 0} blocked\n`;
    }
    if (wiqData && wiqData.accounts && wiqData.accounts[name]) {
      const w = wiqData.accounts[name];
      context += `**Engagement:** ${w.engagementLevel || 'Unknown'}\n`;
      if (w.keyActivities && w.keyActivities.length > 0) {
        context += `**Recent Activities:** ${w.keyActivities.slice(0, 3).join('; ')}\n`;
      }
    }
  }
  return context;
}

// ── Analysis state ──────────────────────────────────────────────────────────
let analysisInProgress = false;
let analysisProgress = { status: 'idle', step: '', pct: 0 };

// ── Azure OpenAI call ───────────────────────────────────────────────────────
async function callAzureOpenAI(systemPrompt, userPrompt) {
  const token = await getToken();
  const url = `${AOAI_ENDPOINT}/openai/deployments/${AOAI_DEPLOYMENT}/chat/completions?api-version=${AOAI_API_VERSION}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      temperature: 1,
      max_completion_tokens: 4096,
      response_format: { type: 'json_object' }
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Azure OpenAI error (${response.status}): ${errText}`);
  }

  const data = await response.json();
  const content = data.choices[0].message.content;
  return JSON.parse(content);
}

// ── Run full analysis ───────────────────────────────────────────────────────
async function runAnalysis(ideaText) {
  analysisInProgress = true;
  const ts = new Date().toISOString();
  const dateLabel = ts.slice(0, 10);
  const customerContext = findCustomerContext(ideaText);

  const baseContext = customerContext
    ? `\n\nThe user's idea mentions specific entities. Here is contextual data:\n${customerContext}`
    : '';

  const result = {
    idea: ideaText,
    timestamp: ts,
    sixHats: null,
    mintoPyramid: null,
    fiveWhys: null,
    premortem: null
  };

  try {
    // ── Step 1: Six Thinking Hats ──────────────────────────────
    analysisProgress = { status: 'running', step: 'Six Thinking Hats (de Bono)', pct: 10 };
    console.log('  🎩 Running Six Thinking Hats...');
    result.sixHats = await callAzureOpenAI(
      `You are a strategic analysis expert applying Edward de Bono's Six Thinking Hats framework. Examine the idea from all six angles. Be specific and substantive — no generic boilerplate. Return JSON.`,
      `Analyze this idea using Six Thinking Hats. For each hat, provide 3-5 specific, actionable bullet points.

IDEA: ${ideaText}${baseContext}

Return JSON in this exact format:
{
  "white": ["fact/data point 1", "fact/data point 2", ...],
  "red": ["emotional reaction 1", "emotional reaction 2", ...],
  "black": ["risk/caution 1", "risk/caution 2", ...],
  "yellow": ["benefit/opportunity 1", "benefit/opportunity 2", ...],
  "green": ["creative alternative 1", "creative alternative 2", ...],
  "blue": ["process/conclusion 1", "process/conclusion 2", ...]
}`
    );

    // ── Step 2: Five Whys + So What ────────────────────────────
    analysisProgress = { status: 'running', step: 'Five Whys + So What (Bull Case)', pct: 35 };
    console.log('  🎯 Running Five Whys + So What...');
    result.fiveWhys = await callAzureOpenAI(
      `You are a strategic analyst reviewing the merits of a proposal (bull case/thesis). Apply the Five Whys technique to find root cause, then chain "So What" to surface implications. Be specific and grounded. Return JSON.`,
      `Review the merits of this idea. Chain "Why" five levels deep to root cause, then chain "So What" five levels to surface implications.

IDEA: ${ideaText}${baseContext}

Return JSON in this exact format:
{
  "whyChain": [
    "Why is this proposed? Because...",
    "Why does that matter? Because...",
    "Why is that important? Because...",
    "Why should we care? Because...",
    "ROOT CAUSE: ..."
  ],
  "soWhatChain": [
    "So what for the team? ...",
    "So what for customers? ...",
    "So what for revenue/growth? ...",
    "So what for competitive position? ...",
    "ULTIMATE IMPLICATION: ..."
  ]
}`
    );

    // ── Step 3: Pre-Mortem (Gary Klein) ────────────────────────
    analysisProgress = { status: 'running', step: 'Pre-Mortem (Gary Klein)', pct: 60 };
    console.log('  💀 Running Pre-Mortem...');
    result.premortem = await callAzureOpenAI(
      `You are a strategic risk analyst using Gary Klein's Pre-Mortem technique. Assume the idea has already been implemented and FAILED. Work backward to identify why. Surface risks that optimism bias hides. Be brutally honest and specific. Return JSON.`,
      `Perform a Pre-Mortem analysis. Assume this idea was implemented and failed 12 months later. Why did it fail?

IDEA: ${ideaText}${baseContext}

Return JSON in this exact format:
{
  "failureStatement": "It is 12 months later. This idea was implemented and it failed. Here's what happened: ...",
  "failureModes": ["specific failure mode 1", "specific failure mode 2", "specific failure mode 3", "specific failure mode 4", "specific failure mode 5"],
  "hiddenRisks": ["risk optimism bias hides 1", "risk 2", "risk 3"],
  "warningSigns": ["early warning sign 1", "warning sign 2", "warning sign 3"],
  "mitigations": ["preventive action 1", "action 2", "action 3", "action 4", "action 5"]
}`
    );

    // ── Step 4: Minto Pyramid ──────────────────────────────────
    analysisProgress = { status: 'running', step: 'Minto Pyramid (Barbara Minto)', pct: 85 };
    console.log('  🔺 Running Minto Pyramid...');
    result.mintoPyramid = await callAzureOpenAI(
      `You are a strategic communication expert using Barbara Minto's Pyramid Principle. Structure the analysis: start with the conclusion, group supporting arguments into logical clusters, back each with evidence. Explicitly separate belief from evidence. Return JSON.`,
      `Analyze this idea using the Minto Pyramid. Start with the conclusion, then group 3-4 supporting arguments with evidence. Explicitly call out where belief differs from evidence.

IDEA: ${ideaText}${baseContext}

Return JSON in this exact format:
{
  "governingThought": "One-sentence conclusion about this idea",
  "keyArguments": [
    {
      "argument": "Supporting argument 1",
      "evidence": ["evidence point 1", "evidence point 2"]
    },
    {
      "argument": "Supporting argument 2",
      "evidence": ["evidence point 1", "evidence point 2"]
    },
    {
      "argument": "Supporting argument 3",
      "evidence": ["evidence point 1", "evidence point 2"]
    }
  ],
  "separationCheck": "Where what we believe differs from what the evidence actually says..."
}`
    );

    // ── Save & Regenerate ──────────────────────────────────────
    analysisProgress = { status: 'running', step: 'Generating dashboard', pct: 95 };
    console.log('  📊 Saving analysis and regenerating dashboard...');

    if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });
    const analysisFile = path.join(OUTPUT_DIR, `analysis-${dateLabel}.json`);
    fs.writeFileSync(analysisFile, JSON.stringify(result, null, 2), 'utf-8');

    // Regenerate HTML dashboard
    execSync(`node generate-analysis-dashboard.js "${analysisFile}"`, { cwd: BASE });

    analysisProgress = { status: 'done', step: 'Complete', pct: 100 };
    analysisInProgress = false;
    console.log('  ✅ Analysis complete!');
    return { status: 'complete', file: analysisFile };

  } catch (err) {
    analysisInProgress = false;
    analysisProgress = { status: 'error', step: err.message, pct: 0 };
    console.error('  ❌ Analysis failed:', err.message);
    if (result.sixHats || result.fiveWhys || result.premortem || result.mintoPyramid) {
      const partialFile = path.join(OUTPUT_DIR, `analysis-${dateLabel}-partial.json`);
      fs.writeFileSync(partialFile, JSON.stringify(result, null, 2), 'utf-8');
      try { execSync(`node generate-analysis-dashboard.js "${partialFile}"`, { cwd: BASE }); } catch (e) {}
    }
    throw err;
  }
}

// ── Helpers ─────────────────────────────────────────────────────────────────
function getLatestDashboard() {
  if (!fs.existsSync(OUTPUT_DIR)) return null;
  const files = fs.readdirSync(OUTPUT_DIR)
    .filter(f => f.startsWith('Analysis-Dashboard-') && f.endsWith('.html'))
    .sort().reverse();
  return files.length > 0 ? path.join(OUTPUT_DIR, files[0]) : null;
}

function getLatestAnalysis() {
  if (!fs.existsSync(OUTPUT_DIR)) return null;
  const files = fs.readdirSync(OUTPUT_DIR)
    .filter(f => f.startsWith('analysis-') && f.endsWith('.json') && !f.includes('idea-input'))
    .sort().reverse();
  return files.length > 0 ? path.join(OUTPUT_DIR, files[0]) : null;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

// ── HTTP Server ─────────────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') { res.writeHead(200); res.end(); return; }

  try {
    // ── Serve Dashboard ─────────────────────────────────────────
    if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) {
      let dashFile = getLatestDashboard();
      if (!dashFile) {
        try {
          execSync('node generate-analysis-dashboard.js', { cwd: BASE });
          dashFile = getLatestDashboard();
        } catch (e) {}
      }
      if (dashFile) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(fs.readFileSync(dashFile, 'utf-8'));
      } else {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('Failed to generate dashboard');
      }
      return;
    }

    // ── Analyze (FULL pipeline) ─────────────────────────────────
    if (req.method === 'POST' && req.url === '/api/analyze') {
      if (!AOAI_ENDPOINT) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'error', message: 'AZURE_OPENAI_ENDPOINT not configured. Set the environment variable and restart.' }));
        return;
      }
      if (analysisInProgress) {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'busy', message: 'Analysis already in progress', progress: analysisProgress }));
        return;
      }

      const body = await readBody(req);
      const payload = JSON.parse(body);
      const ideaText = (payload.idea || '').trim();

      if (!ideaText) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'error', message: 'No idea text provided' }));
        return;
      }

      console.log(`\n🔍 Starting analysis (${ideaText.length} chars)...`);

      runAnalysis(ideaText).then(result => {
        console.log(`✅ Analysis saved → ${result.file}`);
      }).catch(err => {
        console.error(`❌ Analysis failed: ${err.message}`);
      });

      res.writeHead(202, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'started', message: 'Analysis in progress...' }));
      return;
    }

    // ── Progress polling ────────────────────────────────────────
    if (req.method === 'GET' && req.url === '/api/progress') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(analysisProgress));
      return;
    }

    // ── Status ──────────────────────────────────────────────────
    if (req.method === 'GET' && req.url === '/api/status') {
      const latestAnalysis = getLatestAnalysis();
      let analysisTs = null;
      if (latestAnalysis) {
        try {
          const data = JSON.parse(fs.readFileSync(latestAnalysis, 'utf-8'));
          analysisTs = data.timestamp;
        } catch (e) {}
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        analysisInProgress,
        progress: analysisProgress,
        latestAnalysis: latestAnalysis ? path.basename(latestAnalysis) : null,
        analysisTimestamp: analysisTs,
        aoaiConfigured: !!AOAI_ENDPOINT
      }));
      return;
    }

    // ── Refresh Dashboard ───────────────────────────────────────
    if (req.method === 'POST' && req.url === '/api/refresh') {
      const latestAnalysis = getLatestAnalysis();
      if (latestAnalysis) {
        execSync(`node generate-analysis-dashboard.js "${latestAnalysis}"`, { cwd: BASE });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'refreshed' }));
        console.log('🔄 Dashboard refreshed');
      } else {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'no_analysis' }));
      }
      return;
    }

    // ── 404 ─────────────────────────────────────────────────────
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');

  } catch (err) {
    console.error('Server error:', err);
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'error', message: err.message }));
  }
});

server.listen(PORT, () => {
  console.log('');
  console.log('╔═══════════════════════════════════════════════════════════════╗');
  console.log('║  🔬 Ravi\'s BS Meter — Multi-Framework Idea Analysis          ║');
  console.log('║                                                               ║');
  console.log(`║  → http://localhost:${PORT}                                    ║`);
  console.log('║                                                               ║');
  console.log('║  Paste your idea → Click "🔍 Analyze" → Done!                ║');
  console.log(`║  Azure OpenAI: ${AOAI_ENDPOINT ? '✅ configured' : '❌ NOT SET — set AZURE_OPENAI_ENDPOINT'}         ║`);
  console.log('║                                                               ║');
  console.log('║  Press Ctrl+C to stop                                         ║');
  console.log('╚═══════════════════════════════════════════════════════════════╝');
  console.log('');
});
