#!/usr/bin/env node
/**
 * Analysis Dashboard Generator — Standalone Interactive App
 *
 * Produces a self-contained HTML application with:
 *   - Editable textarea for idea input
 *   - File upload (drag & drop + button)
 *   - Customer context panel (ACR revenue, MSX pipeline, WorkIQ activity)
 *   - Four-framework analysis display
 *
 * Usage:
 *   node generate-analysis-dashboard.js <analysis.json>
 *   node generate-analysis-dashboard.js   (reads latest from analysis_output/)
 */

const fs = require('fs');
const path = require('path');

const BASE = __dirname;
const OUTPUT_DIR = path.join(BASE, 'analysis_output');

// Optional customer data sources (set via environment variables for enriched analysis)
const DATA_DIR = process.env.DATA_DIR || '';
const MSX_FILE = DATA_DIR ? path.join(DATA_DIR, 'msx', 'msx-latest.json') : '';
const WORKIQ_FILE = DATA_DIR ? path.join(DATA_DIR, 'workiq', 'workiq-latest.json') : '';
const ACC_CSV = process.env.ACCOUNT_CSV || '';
const ACR_CSV = process.env.ACR_CSV || '';

// ── CSV Parser ──────────────────────────────────────────────────────────────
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
function parseMoney(val) {
  if (!val) return 0;
  return parseFloat(val.replace(/[$,\s]/g, '')) || 0;
}

// ── Month columns ───────────────────────────────────────────────────────────
const MONTHS = [
  'July, 2025', 'August, 2025', 'September, 2025', 'October, 2025',
  'November, 2025', 'December, 2025', 'January, 2026', 'February, 2026'
];
const MONTH_LABELS = ['Jul 25','Aug 25','Sep 25','Oct 25','Nov 25','Dec 25','Jan 26','Feb 26'];

// ── Resolve analysis input ──────────────────────────────────────────────────
let inputFile = process.argv[2];
if (!inputFile) {
  if (!fs.existsSync(OUTPUT_DIR)) {
    console.log('No analysis_output/ directory. Generating empty dashboard template...');
  } else {
    const files = fs.readdirSync(OUTPUT_DIR)
      .filter(f => f.startsWith('analysis-') && f.endsWith('.json'))
      .sort().reverse();
    if (files.length > 0) {
      inputFile = path.join(OUTPUT_DIR, files[0]);
      console.log(`Using latest: ${files[0]}`);
    }
  }
}
if (inputFile && !path.isAbsolute(inputFile)) {
  inputFile = path.join(process.cwd(), inputFile);
}

let data = {};
if (inputFile && fs.existsSync(inputFile)) {
  data = JSON.parse(fs.readFileSync(inputFile, 'utf-8'));
}
const ts = data.timestamp || new Date().toISOString();
const dateLabel = ts.slice(0, 10);

// ── Load MSX data ───────────────────────────────────────────────────────────
let msxData = null;
if (MSX_FILE && fs.existsSync(MSX_FILE)) {
  try {
    msxData = JSON.parse(fs.readFileSync(MSX_FILE, 'utf-8'));
    console.log(`  MSX data loaded: ${Object.keys(msxData.accounts || {}).length} accounts`);
  } catch (e) { console.log('  MSX data: parse error, skipping'); }
}

// ── Load WorkIQ data (optional) ─────────────────────────────────────────────
let workiqData = null;
if (WORKIQ_FILE && fs.existsSync(WORKIQ_FILE)) {
  try {
    workiqData = JSON.parse(fs.readFileSync(WORKIQ_FILE, 'utf-8'));
    console.log(`  WorkIQ data loaded: ${Object.keys(workiqData.accounts || {}).length} accounts`);
  } catch (e) { console.log('  WorkIQ data: parse error, skipping'); }
}

// ── Load ACR data (optional) ────────────────────────────────────────────────
let acrLookup = {};
let accountList = [];
if (ACC_CSV && ACR_CSV && fs.existsSync(ACC_CSV) && fs.existsSync(ACR_CSV)) {
  try {
    const accRows = parseCSV(fs.readFileSync(ACC_CSV, 'utf-8'));
    const acrRows = parseCSV(fs.readFileSync(ACR_CSV, 'utf-8'));
    accRows.filter(r => r.Pod !== 'HTP - Do Not Use').forEach(r => {
      accountList.push({ name: r.Name, tpid: r.TPID, pod: r.Pod, se: r.SE, ae: r.AE });
    });
    // Build ACR per TPID
    acrRows.forEach(r => {
      const tpid = r['TPID'];
      if (!acrLookup[tpid]) acrLookup[tpid] = { monthly: new Array(8).fill(0), byPillar: {} };
      const d = acrLookup[tpid];
      const pillar = r['Super Strategic Pillar'];
      if (pillar && !d.byPillar[pillar]) d.byPillar[pillar] = new Array(8).fill(0);
      MONTHS.forEach((m, idx) => {
        const val = parseMoney(r[m]);
        d.monthly[idx] += val;
        if (pillar) d.byPillar[pillar][idx] += val;
      });
    });
    console.log(`  ACR data loaded: ${Object.keys(acrLookup).length} accounts with revenue`);
  } catch (e) { console.log('  ACR data: error loading, skipping'); }
}

// ── Build customer context from analysis data ───────────────────────────────
// Match customer names mentioned in customerContext or auto-detect from idea text
let customerContextData = [];
if (data.customerContext && data.customerContext.customers) {
  customerContextData = data.customerContext.customers;
} else {
  // Auto-match customer names from idea text against account list
  const ideaLower = (data.idea || '').toLowerCase();
  accountList.forEach(acc => {
    if (ideaLower.includes(acc.name.toLowerCase())) {
      const ctx = { name: acc.name, tpid: acc.tpid, pod: acc.pod, se: acc.se, ae: acc.ae };
      // ACR
      if (acrLookup[acc.tpid]) {
        const acr = acrLookup[acc.tpid];
        ctx.acr = {
          monthly: acr.monthly.map(v => Math.round(v)),
          total: Math.round(acr.monthly.reduce((s,v)=>s+v, 0)),
          latest: Math.round(acr.monthly[7]),
          mom: acr.monthly[6] > 0 ? Math.round(((acr.monthly[7]-acr.monthly[6])/acr.monthly[6])*1000)/10 : 0,
          byPillar: {}
        };
        Object.entries(acr.byPillar).forEach(([p, m]) => {
          ctx.acr.byPillar[p] = m.map(v => Math.round(v));
        });
      }
      // MSX
      if (msxData && msxData.accounts) {
        const msxAcc = msxData.accounts[acc.name];
        if (msxAcc) {
          ctx.msx = {
            opportunities: msxAcc.opportunities || { count: 0, totalValue: 0, items: [] },
            milestones: msxAcc.milestones || { total: 0, onTrack: 0, atRisk: 0, blocked: 0, completed: 0, items: [] }
          };
        }
      }
      // WorkIQ
      if (workiqData && workiqData.accounts) {
        const wiqAcc = workiqData.accounts[acc.name];
        if (wiqAcc) {
          ctx.workiq = {
            keyActivities: wiqAcc.keyActivities || [],
            pendingActions: wiqAcc.pendingActions || [],
            asks: wiqAcc.asks || [],
            engagementLevel: wiqAcc.engagementLevel || 'Unknown'
          };
        }
      }
      customerContextData.push(ctx);
    }
  });
}

// ── Build embeddable data blobs ─────────────────────────────────────────────
const embeddedData = JSON.stringify(data);
const embeddedCustomerCtx = JSON.stringify(customerContextData);
const embeddedAccountList = JSON.stringify(accountList.map(a => a.name));
const embeddedMonthLabels = JSON.stringify(MONTH_LABELS);

// ── Helpers ─────────────────────────────────────────────────────────────────
function esc(s) {
  if (!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ── Build HTML ──────────────────────────────────────────────────────────────
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Ravi's BS Meter App</title>
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  body {
    font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif;
    background: #1a1a2e;
    color: #e0e0e0;
    min-height: 100vh;
  }
  .header {
    background: linear-gradient(135deg, #0f3460 0%, #16213e 100%);
    padding: 24px 40px;
    border-bottom: 3px solid #e94560;
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .header h1 { font-size:24px; font-weight:700; color:#fff; }
  .header .subtitle { font-size:12px; color:#94a3b8; margin-top:2px; }
  .header .ts { font-size:11px; color:#64748b; }
  .container { padding:24px 40px 40px; max-width:1700px; margin:0 auto; }

  /* ── Idea Input Box ─────────────────────────────── */
  .idea-box {
    background: #16697a;
    border-radius: 10px;
    padding: 20px 24px;
    margin-bottom: 20px;
    border-left: 5px solid #ffa62b;
  }
  .idea-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 12px;
  }
  .idea-header .label {
    font-size: 13px;
    font-weight: 600;
    color: #ffa62b;
    text-transform: uppercase;
    letter-spacing: 1px;
  }
  .idea-actions {
    display: flex;
    gap: 8px;
  }
  .idea-actions button {
    padding: 6px 14px;
    border: none;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.2s;
  }
  .btn-upload { background: #ffa62b; color: #1a1a2e; }
  .btn-upload:hover { background: #ffb84d; }
  .btn-clear { background: rgba(255,255,255,0.1); color: #fff; }
  .btn-clear:hover { background: rgba(255,255,255,0.2); }
  .btn-copy { background: #e94560; color: #fff; }
  .btn-copy:hover { background: #f25e76; }
  .btn-save { background: #6bcb77; color: #1a1a2e; }
  .btn-save:hover { background: #82d98e; }
  .btn-analyze {
    background: linear-gradient(135deg, #e94560, #ff6b6b);
    color: #fff;
    font-size: 14px;
    padding: 10px 24px;
    border: none;
    border-radius: 8px;
    font-weight: 700;
    cursor: pointer;
    letter-spacing: 0.5px;
    transition: all 0.2s;
    box-shadow: 0 2px 8px rgba(233,69,96,0.3);
  }
  .btn-analyze:hover { background: linear-gradient(135deg, #f25e76, #ff8a8a); box-shadow: 0 4px 16px rgba(233,69,96,0.4); }
  .btn-analyze:disabled { opacity: 0.5; cursor: not-allowed; }
  .btn-refresh {
    background: #4d96ff;
    color: #fff;
    font-size: 12px;
    padding: 6px 14px;
    border: none;
    border-radius: 6px;
    font-weight: 600;
    cursor: pointer;
  }
  .btn-refresh:hover { background: #6aabff; }
  .status-bar {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-top: 10px;
    padding: 10px 14px;
    background: rgba(0,0,0,0.2);
    border-radius: 6px;
    font-size: 13px;
    color: #94a3b8;
  }
  .status-bar.success { color: #6bcb77; border-left: 3px solid #6bcb77; }
  .status-bar.pending { color: #ffa62b; border-left: 3px solid #ffa62b; }
  .status-bar.error { color: #e94560; border-left: 3px solid #e94560; }
  .spinner {
    display: inline-block;
    width: 14px; height: 14px;
    border: 2px solid rgba(255,255,255,0.2);
    border-top-color: #ffa62b;
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  #ideaInput {
    width: 100%;
    min-height: 120px;
    background: rgba(0,0,0,0.2);
    border: 1px solid rgba(255,255,255,0.15);
    border-radius: 8px;
    padding: 16px;
    font-size: 15px;
    line-height: 1.7;
    color: #fff;
    resize: vertical;
    font-family: inherit;
    transition: border-color 0.2s;
  }
  #ideaInput:focus { outline: none; border-color: #ffa62b; }
  #ideaInput::placeholder { color: rgba(255,255,255,0.35); }

  /* Drop zone styling */
  .idea-box.dragover {
    border-color: #6bcb77;
    background: rgba(22,105,122,0.9);
    box-shadow: 0 0 20px rgba(107,203,119,0.3);
  }
  .drop-hint {
    text-align: center;
    padding: 8px;
    font-size: 12px;
    color: rgba(255,255,255,0.35);
    margin-top: 8px;
  }

  /* Hidden file input */
  #fileInput { display: none; }

  /* ── Customer Context Panel ─────────────────────── */
  .ctx-panel {
    background: #1e3a5f;
    border-radius: 10px;
    margin-bottom: 20px;
    overflow: hidden;
    border: 1px solid rgba(255,255,255,0.08);
  }
  .ctx-panel.hidden { display: none; }
  .ctx-toggle {
    width: 100%;
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 14px 24px;
    background: rgba(0,0,0,0.15);
    border: none;
    color: #fff;
    cursor: pointer;
    font-size: 14px;
    font-weight: 600;
    font-family: inherit;
  }
  .ctx-toggle:hover { background: rgba(0,0,0,0.25); }
  .ctx-toggle .arrow { transition: transform 0.3s; }
  .ctx-toggle .arrow.open { transform: rotate(180deg); }
  .ctx-body { padding: 20px 24px; display: none; }
  .ctx-body.open { display: block; }
  .ctx-customer {
    background: rgba(0,0,0,0.2);
    border-radius: 8px;
    padding: 16px 20px;
    margin-bottom: 14px;
  }
  .ctx-customer:last-child { margin-bottom: 0; }
  .ctx-customer h3 { font-size:16px; color:#ffa62b; margin-bottom:12px; }
  .ctx-row { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 16px; }
  .ctx-col h4 { font-size:12px; color:#94a3b8; text-transform:uppercase; letter-spacing:1px; margin-bottom:8px; }
  .ctx-col p, .ctx-col li { font-size:13px; line-height:1.5; color:#ddd; }
  .ctx-col ul { padding-left:16px; }
  .ctx-col li { margin-bottom:4px; }
  .ctx-stat { display:inline-block; padding:4px 10px; border-radius:4px; font-size:12px; font-weight:600; margin:2px 4px 2px 0; }
  .ctx-stat.green { background:rgba(107,203,119,0.15); color:#6bcb77; }
  .ctx-stat.red { background:rgba(233,69,96,0.15); color:#e94560; }
  .ctx-stat.blue { background:rgba(77,150,255,0.15); color:#4d96ff; }
  .ctx-stat.yellow { background:rgba(255,217,61,0.15); color:#ffd93d; }
  .acr-chart { margin:8px 0; }
  .acr-bar-row { display:flex; align-items:center; gap:6px; margin-bottom:3px; }
  .acr-bar-label { width:50px; font-size:10px; color:#94a3b8; text-align:right; }
  .acr-bar { height:14px; border-radius:3px; background:#4d96ff; min-width:2px; transition: width 0.3s; }
  .acr-bar-val { font-size:10px; color:#94a3b8; }

  /* ── Three-column layout ────────────────────────── */
  .three-col {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    gap: 20px;
    margin-bottom: 20px;
  }
  .col-label {
    font-size: 11px;
    color: #94a3b8;
    margin-bottom: 6px;
    font-weight: 500;
  }

  /* ── Cards ──────────────────────────────────────── */
  .card {
    background: #16697a;
    border-radius: 10px;
    padding: 22px 24px;
    min-height: 320px;
  }
  .card h2 {
    font-size:17px; font-weight:700; color:#fff;
    margin-bottom:14px; padding-bottom:10px;
    border-bottom: 2px solid rgba(255,255,255,0.15);
  }
  .card h3 { font-size:13px; font-weight:600; color:#ffa62b; margin:12px 0 6px; }
  .card p, .card li { font-size:13px; line-height:1.6; color:#e8e8e8; }
  .card ul, .card ol { padding-left:18px; margin-bottom:8px; }
  .card li { margin-bottom:5px; }
  .empty-state {
    text-align: center;
    padding: 40px 20px;
    color: rgba(255,255,255,0.25);
    font-size: 14px;
  }
  .empty-state .icon { font-size: 32px; margin-bottom: 10px; }

  /* ── Full-width bottom card ─────────────────────── */
  .full-width {
    background: #16697a;
    border-radius: 10px;
    padding: 24px 28px;
  }
  .full-width h2 {
    font-size:18px; font-weight:700; color:#fff;
    margin-bottom:14px; padding-bottom:10px;
    border-bottom: 2px solid rgba(255,255,255,0.15);
  }
  .label-bottom { font-size:11px; color:#94a3b8; margin-bottom:6px; font-weight:500; }

  /* ── Minto sections ─────────────────────────────── */
  .minto-grid { display:grid; grid-template-columns:1fr; gap:16px; }
  .minto-section {
    background: rgba(0,0,0,0.15);
    border-radius: 8px;
    padding: 16px 20px;
  }
  .minto-section h3 { font-size:14px; font-weight:700; color:#ffa62b; margin-bottom:8px; }
  .minto-section p, .minto-section li { font-size:13px; line-height:1.6; color:#e8e8e8; }
  .minto-section ul, .minto-section ol { padding-left:18px; }
  .minto-section li { margin-bottom:4px; }
  .arg-cluster {
    background: rgba(255,255,255,0.05);
    border-radius: 6px;
    padding: 12px 16px;
    margin-bottom: 10px;
    border-left: 3px solid #ffa62b;
  }
  .arg-cluster .arg-title { font-weight:700; color:#fff; margin-bottom:5px; font-size:13px; }

  /* ── Six Hats ───────────────────────────────────── */
  .hat-section {
    margin-bottom: 10px;
    padding: 8px 12px;
    border-radius: 6px;
    background: rgba(0,0,0,0.12);
  }
  .hat-section .hat-label {
    font-weight:700; font-size:12px; margin-bottom:4px;
    display:flex; align-items:center; gap:5px;
  }
  .hat-white .hat-label { color:#f0f0f0; }
  .hat-red .hat-label { color:#ff6b6b; }
  .hat-black .hat-label { color:#a0a0a0; }
  .hat-yellow .hat-label { color:#ffd93d; }
  .hat-green .hat-label { color:#6bcb77; }
  .hat-blue .hat-label { color:#4d96ff; }
  .hat-section ul { padding-left:16px; margin:0; }
  .hat-section li { font-size:12px; margin-bottom:3px; color:#ddd; }

  /* ── Why/So-What chain ──────────────────────────── */
  .chain { margin-bottom:14px; }
  .chain-step { display:flex; align-items:flex-start; gap:8px; margin-bottom:6px; }
  .chain-step .step-num {
    flex-shrink:0; width:24px; height:24px; border-radius:50%;
    display:flex; align-items:center; justify-content:center;
    font-size:11px; font-weight:700; color:#fff;
  }
  .why-chain .step-num { background:#e94560; }
  .sowhat-chain .step-num { background:#ffa62b; color:#1a1a2e; }
  .chain-step .step-text { font-size:13px; line-height:1.5; color:#e8e8e8; padding-top:1px; }

  /* ── Pre-mortem ─────────────────────────────────── */
  .failure-stmt {
    background: rgba(233,69,96,0.15);
    border-left: 4px solid #e94560;
    border-radius: 6px;
    padding: 12px 16px;
    margin-bottom: 14px;
    font-style: italic;
    color: #ff9a9a;
    font-size: 13px;
    line-height: 1.6;
  }

  /* ── Toast ──────────────────────────────────────── */
  .toast {
    position: fixed; bottom: 30px; right: 30px;
    padding: 12px 20px; border-radius: 8px;
    background: #6bcb77; color: #1a1a2e;
    font-size: 13px; font-weight: 600;
    transform: translateY(100px); opacity: 0;
    transition: all 0.3s ease;
    z-index: 1000;
  }
  .toast.show { transform: translateY(0); opacity: 1; }

  /* ── Responsive ─────────────────────────────────── */
  @media (max-width:1100px) {
    .three-col { grid-template-columns:1fr; }
    .container { padding:16px 20px 30px; }
    .ctx-row { grid-template-columns:1fr; }
  }
  @media print {
    body { background:#fff; color:#222; }
    .card, .full-width, .idea-box, .ctx-panel { background:#f0f7fa; color:#222; border:1px solid #ccc; }
    .card h2, .full-width h2, .card p, .card li { color:#222; }
  }
</style>
</head>
<body>

<div class="header">
  <div>
    <h1>🔬 Ravi's BS Meter App</h1>
    <div class="subtitle">Multi-Framework Idea Analysis — Cut Through the Noise</div>
  </div>
  <div class="ts" id="tsLabel"></div>
</div>

<div class="container">

  <!-- ═══ IDEA INPUT ═══ -->
  <div class="idea-box" id="ideaBox">
    <div class="idea-header">
      <div class="label">💡 Idea / Proposal Under Analysis</div>
      <div class="idea-actions">
        <button class="btn-upload" onclick="document.getElementById('fileInput').click()">📁 Upload File</button>
        <button class="btn-clear" onclick="clearIdea()">✕ Clear</button>
        <button class="btn-analyze" onclick="submitForAnalysis()" id="analyzeBtn">🔍 Analyze</button>
        <button class="btn-refresh" onclick="refreshDashboard()">🔄 Refresh</button>
      </div>
    </div>
    <textarea id="ideaInput" placeholder="Paste your idea, proposal, or pitch deck text here...&#10;&#10;You can also drag & drop a file (.txt, .md, .csv, .json) onto this area.&#10;&#10;Then click the '🔍 Analyze' button to submit for analysis."></textarea>
    <input type="file" id="fileInput" accept=".txt,.md,.csv,.json,.log,.xml,.html,.htm,.js,.ts,.py" onchange="handleFileUpload(event)">
    <div class="drop-hint">💧 Drag & drop files here — supports .txt, .md, .csv, .json and more</div>
    <div class="status-bar" id="statusBar" style="display:none;"></div>
  </div>

  <!-- ═══ CUSTOMER CONTEXT PANEL ═══ -->
  <div class="ctx-panel" id="ctxPanel">
    <button class="ctx-toggle" onclick="toggleCtx()">
      <span>📊 Customer Context — Azure Revenue, MSX Pipeline &amp; WorkIQ Activity</span>
      <span class="arrow" id="ctxArrow">▼</span>
    </button>
    <div class="ctx-body" id="ctxBody"></div>
  </div>

  <!-- ═══ THREE-COLUMN ANALYSIS ═══ -->
  <div class="three-col">

    <!-- Column 1: Bull Case / Five Whys + So What -->
    <div>
      <div class="col-label">Review the merits of the point being made (Bull Case/thesis)</div>
      <div class="card" id="fiveWhysCard"></div>
    </div>

    <!-- Column 2: Pre-Mortem (Gary Klein) -->
    <div>
      <div class="col-label">Review what is missed out in the argument (antithesis, <strong>Gary Klein method</strong>)</div>
      <div class="card" id="premortemCard"></div>
    </div>

    <!-- Column 3: Six Thinking Hats -->
    <div>
      <div class="col-label">Use <strong>Six Thinking Hats (Edward de Bono)</strong> Method</div>
      <div class="card" id="sixHatsCard"></div>
    </div>
  </div>

  <!-- ═══ FULL-WIDTH MINTO PYRAMID ═══ -->
  <div class="label-bottom">Describe the idea in simplified way using Barbara Minto Principle</div>
  <div class="full-width" id="mintoCard"></div>
</div>

<!-- Toast notification -->
<div class="toast" id="toast"></div>

<script>
// ═══════════════════════════════════════════════════════════════════════════
// EMBEDDED DATA
// ═══════════════════════════════════════════════════════════════════════════
var analysisData = ${embeddedData || '{}'};
var customerCtx = ${embeddedCustomerCtx || '[]'};
var accountNames = ${embeddedAccountList || '[]'};
var monthLabels = ${embeddedMonthLabels || '[]'};

// ═══════════════════════════════════════════════════════════════════════════
// INIT
// ═══════════════════════════════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', function() {
  if (analysisData.idea) {
    document.getElementById('ideaInput').value = analysisData.idea;
  }
  if (analysisData.timestamp) {
    document.getElementById('tsLabel').textContent = 'Generated: ' + analysisData.timestamp;
  }
  renderAnalysis();
  renderCustomerContext();
  setupDragDrop();
});

// ═══════════════════════════════════════════════════════════════════════════
// FILE HANDLING
// ═══════════════════════════════════════════════════════════════════════════
function handleFileUpload(e) {
  var file = e.target.files[0];
  if (!file) return;
  readFile(file);
}

function readFile(file) {
  var reader = new FileReader();
  reader.onload = function(ev) {
    document.getElementById('ideaInput').value = ev.target.result;
    showToast('File loaded: ' + file.name);
  };
  reader.readAsText(file);
}

function setupDragDrop() {
  var box = document.getElementById('ideaBox');
  box.addEventListener('dragover', function(e) {
    e.preventDefault();
    box.classList.add('dragover');
  });
  box.addEventListener('dragleave', function(e) {
    e.preventDefault();
    box.classList.remove('dragover');
  });
  box.addEventListener('drop', function(e) {
    e.preventDefault();
    box.classList.remove('dragover');
    if (e.dataTransfer.files.length > 0) {
      readFile(e.dataTransfer.files[0]);
    }
  });
}

// ═══════════════════════════════════════════════════════════════════════════
// IDEA ACTIONS
// ═══════════════════════════════════════════════════════════════════════════
function clearIdea() {
  document.getElementById('ideaInput').value = '';
  document.getElementById('ideaInput').focus();
  hideStatus();
}

// ═══════════════════════════════════════════════════════════════════════════
// ANALYSIS TRIGGER
// ═══════════════════════════════════════════════════════════════════════════
var isServerMode = false;

function detectServerMode() {
  return window.location.protocol === 'http:' || window.location.protocol === 'https:';
}

function submitForAnalysis() {
  var text = document.getElementById('ideaInput').value.trim();
  if (!text) { showStatus('Enter an idea or paste text first', 'error'); return; }

  var btn = document.getElementById('analyzeBtn');
  btn.disabled = true;
  btn.textContent = '⏳ Analyzing...';

  var payload = JSON.stringify({ idea: text, timestamp: new Date().toISOString() });

  if (detectServerMode()) {
    showStatus('<span class="spinner"></span> Submitting to Azure OpenAI for analysis...', 'pending');

    fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload
    })
    .then(function(r) { return r.json(); })
    .then(function(data) {
      if (data.status === 'started') {
        // Poll for progress
        pollProgress();
      } else if (data.status === 'busy') {
        showStatus('⏳ Analysis already in progress: ' + data.progress.step, 'pending');
        pollProgress();
      } else {
        btn.disabled = false;
        btn.textContent = '🔍 Analyze';
        showStatus('❌ ' + (data.message || 'Unknown error'), 'error');
      }
    })
    .catch(function(err) {
      btn.disabled = false;
      btn.textContent = '🔍 Analyze';
      showStatus('❌ Server error: ' + err.message + '. Is the server running? <code>npm run analysis:serve</code>', 'error');
    });
  } else {
    btn.disabled = false;
    btn.textContent = '🔍 Analyze';
    downloadIdea(payload);
  }
}

var pollTimer = null;
function pollProgress() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(function() {
    fetch('/api/progress')
      .then(function(r) { return r.json(); })
      .then(function(p) {
        if (p.status === 'running') {
          showStatus(
            '<span class="spinner"></span> <strong>' + esc(p.step) + '</strong> (' + p.pct + '%)'
            + '<div style="margin-top:6px;background:rgba(0,0,0,0.3);border-radius:4px;height:6px;overflow:hidden;">'
            + '<div style="width:' + p.pct + '%;height:100%;background:#ffa62b;border-radius:4px;transition:width 0.5s;"></div></div>',
            'pending'
          );
        } else if (p.status === 'done') {
          clearInterval(pollTimer);
          pollTimer = null;
          showStatus('✅ Analysis complete! Reloading dashboard...', 'success');
          var btn = document.getElementById('analyzeBtn');
          btn.disabled = false;
          btn.textContent = '🔍 Analyze';
          setTimeout(function() { window.location.reload(); }, 1500);
        } else if (p.status === 'error') {
          clearInterval(pollTimer);
          pollTimer = null;
          var btn = document.getElementById('analyzeBtn');
          btn.disabled = false;
          btn.textContent = '🔍 Analyze';
          showStatus('❌ Analysis failed: ' + esc(p.step), 'error');
        }
      })
      .catch(function() {
        // Ignore transient fetch errors during polling
      });
  }, 2000);
}

function downloadIdea(payload) {
  var blob = new Blob([payload], { type: 'application/json' });
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'idea-input.json';
  a.click();
  URL.revokeObjectURL(a.href);
  showStatus(
    '💾 Downloaded <strong>idea-input.json</strong>. Move it to <code>analysis_output/</code> folder, ' +
    'then tell the Copilot CLI agent: <em>"Analyze the idea using ANALYSIS-DASHBOARD-AGENT.md"</em>',
    'pending'
  );
}

function refreshDashboard() {
  if (detectServerMode()) {
    showStatus('<span class="spinner"></span> Refreshing dashboard...', 'pending');
    fetch('/api/refresh', { method: 'POST' })
      .then(function(r) { return r.json(); })
      .then(function(data) {
        if (data.status === 'refreshed') {
          showStatus('✅ Dashboard refreshed! Reloading...', 'success');
          setTimeout(function() { window.location.reload(); }, 1000);
        } else {
          showStatus('No analysis results yet. Run the agent first, then refresh.', 'pending');
        }
      })
      .catch(function() {
        window.location.reload();
      });
  } else {
    window.location.reload();
  }
}

function showStatus(msg, type) {
  var bar = document.getElementById('statusBar');
  bar.innerHTML = msg;
  bar.className = 'status-bar ' + (type || '');
  bar.style.display = 'flex';
}
function hideStatus() {
  document.getElementById('statusBar').style.display = 'none';
}

// ═══════════════════════════════════════════════════════════════════════════
// RENDER ANALYSIS PANELS
// ═══════════════════════════════════════════════════════════════════════════
function esc(s) {
  if (!s) return '';
  var d = document.createElement('div');
  d.textContent = String(s);
  return d.innerHTML;
}

function renderAnalysis() {
  renderFiveWhys();
  renderPremortem();
  renderSixHats();
  renderMinto();
}

function renderFiveWhys() {
  var el = document.getElementById('fiveWhysCard');
  var d = analysisData.fiveWhys;
  if (!d || (!d.whyChain && !d.soWhatChain)) {
    el.innerHTML = '<h2>🎯 Bull Case — Five Whys + So What</h2>' + emptyState('Analysis will appear here after running the agent');
    return;
  }
  var html = '<h2>🎯 Bull Case — Five Whys + So What</h2>';
  html += '<h3>Five Whys (Root Cause Chain)</h3><div class="chain why-chain">';
  (d.whyChain || []).forEach(function(w, i) {
    html += '<div class="chain-step"><div class="step-num">' + (i+1) + '</div><div class="step-text">' + esc(w) + '</div></div>';
  });
  html += '</div><h3>So What (Implication Chain)</h3><div class="chain sowhat-chain">';
  (d.soWhatChain || []).forEach(function(s, i) {
    html += '<div class="chain-step"><div class="step-num">' + (i+1) + '</div><div class="step-text">' + esc(s) + '</div></div>';
  });
  html += '</div>';
  el.innerHTML = html;
}

function renderPremortem() {
  var el = document.getElementById('premortemCard');
  var d = analysisData.premortem;
  if (!d) {
    el.innerHTML = '<h2>💀 Pre-Mortem — Gary Klein</h2>' + emptyState('Analysis will appear here after running the agent');
    return;
  }
  var html = '<h2>💀 Pre-Mortem — Gary Klein</h2>';
  if (d.failureStatement) html += '<div class="failure-stmt">' + esc(d.failureStatement) + '</div>';
  html += '<h3>Top Failure Modes</h3>' + bulletList(d.failureModes);
  html += '<h3>Hidden Risks (Optimism Bias)</h3>' + bulletList(d.hiddenRisks);
  html += '<h3>⚠️ Warning Signs</h3>' + bulletList(d.warningSigns);
  html += '<h3>🛡️ Mitigations</h3>' + bulletList(d.mitigations);
  el.innerHTML = html;
}

function renderSixHats() {
  var el = document.getElementById('sixHatsCard');
  var d = analysisData.sixHats;
  if (!d) {
    el.innerHTML = '<h2>🎩 Six Thinking Hats</h2>' + emptyState('Analysis will appear here after running the agent');
    return;
  }
  var html = '<h2>🎩 Six Thinking Hats</h2>';
  html += hatSection('hat-white', '⬜ White Hat — Facts & Data', d.white);
  html += hatSection('hat-red', '❤️ Red Hat — Emotions & Intuition', d.red);
  html += hatSection('hat-black', '⬛ Black Hat — Risks & Caution', d.black);
  html += hatSection('hat-yellow', '🟨 Yellow Hat — Benefits & Optimism', d.yellow);
  html += hatSection('hat-green', '🟩 Green Hat — Creative Alternatives', d.green);
  html += hatSection('hat-blue', '🟦 Blue Hat — Process & Meta', d.blue);
  el.innerHTML = html;
}

function renderMinto() {
  var el = document.getElementById('mintoCard');
  var d = analysisData.mintoPyramid;
  if (!d) {
    el.innerHTML = '<h2>🔺 Minto Pyramid — Barbara Minto</h2>' + emptyState('Analysis will appear here after running the agent');
    return;
  }
  var html = '<h2>🔺 Minto Pyramid — Barbara Minto</h2><div class="minto-grid">';
  html += '<div class="minto-section"><h3>Governing Thought (Conclusion)</h3><p>' + esc(d.governingThought) + '</p></div>';
  html += '<div class="minto-section"><h3>Key Arguments & Evidence</h3>';
  (d.keyArguments || []).forEach(function(a) {
    html += '<div class="arg-cluster"><div class="arg-title">' + esc(a.argument) + '</div>';
    if (a.evidence && a.evidence.length) {
      html += '<ul>' + a.evidence.map(function(e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul>';
    }
    html += '</div>';
  });
  html += '</div>';
  html += '<div class="minto-section"><h3>Separation Check — Belief vs. Evidence</h3><p>' + esc(d.separationCheck) + '</p></div>';
  html += '</div>';
  el.innerHTML = html;
}

// ═══════════════════════════════════════════════════════════════════════════
// CUSTOMER CONTEXT
// ═══════════════════════════════════════════════════════════════════════════
function renderCustomerContext() {
  var panel = document.getElementById('ctxPanel');
  if (!customerCtx || customerCtx.length === 0) {
    panel.classList.add('hidden');
    return;
  }
  panel.classList.remove('hidden');
  var body = document.getElementById('ctxBody');
  var html = '';
  customerCtx.forEach(function(c) {
    html += '<div class="ctx-customer">';
    html += '<h3>🏢 ' + esc(c.name) + '</h3>';
    html += '<div class="ctx-row">';

    // ACR Column
    html += '<div class="ctx-col"><h4>📈 Azure Revenue (ACR)</h4>';
    if (c.acr) {
      html += '<div>';
      html += '<span class="ctx-stat blue">Total: $' + fmt(c.acr.total) + '</span>';
      html += '<span class="ctx-stat blue">Latest: $' + fmt(c.acr.latest) + '</span>';
      var momClass = c.acr.mom >= 0 ? 'green' : 'red';
      html += '<span class="ctx-stat ' + momClass + '">MoM: ' + (c.acr.mom >= 0 ? '+' : '') + c.acr.mom + '%</span>';
      html += '</div>';
      // Mini bar chart
      if (c.acr.monthly) {
        var maxVal = Math.max.apply(null, c.acr.monthly) || 1;
        html += '<div class="acr-chart">';
        c.acr.monthly.forEach(function(v, i) {
          var pct = Math.max(2, (v / maxVal) * 100);
          html += '<div class="acr-bar-row"><span class="acr-bar-label">' + (monthLabels[i]||'') + '</span>';
          html += '<div class="acr-bar" style="width:' + pct + '%"></div>';
          html += '<span class="acr-bar-val">$' + fmt(v) + '</span></div>';
        });
        html += '</div>';
      }
      // Top pillars
      if (c.acr.byPillar) {
        var pillars = Object.entries(c.acr.byPillar)
          .map(function(e) { return { name: e[0], total: e[1].reduce(function(s,v){return s+v;}, 0) }; })
          .filter(function(p) { return p.total > 0; })
          .sort(function(a,b) { return b.total - a.total; })
          .slice(0, 5);
        if (pillars.length > 0) {
          html += '<div style="margin-top:8px;font-size:11px;color:#94a3b8;">Top Pillars:</div><ul>';
          pillars.forEach(function(p) { html += '<li>' + esc(p.name) + ': $' + fmt(p.total) + '</li>'; });
          html += '</ul>';
        }
      }
    } else {
      html += '<p style="opacity:.5">No ACR data</p>';
    }
    html += '</div>';

    // MSX Column
    html += '<div class="ctx-col"><h4>💼 MSX Pipeline & Milestones</h4>';
    if (c.msx) {
      var o = c.msx.opportunities || {};
      html += '<div>';
      html += '<span class="ctx-stat blue">Opps: ' + (o.count||0) + '</span>';
      html += '<span class="ctx-stat green">Pipeline: $' + fmt(o.totalValue||0) + '</span>';
      html += '</div>';
      if (o.items && o.items.length > 0) {
        html += '<div style="margin-top:6px;font-size:11px;color:#94a3b8;">Open Opportunities:</div><ul>';
        o.items.slice(0, 5).forEach(function(opp) {
          html += '<li><strong>' + esc(opp.name) + '</strong> — $' + fmt(opp.value) + ' (' + esc(opp.stage) + ', ' + esc(opp.forecast) + ')</li>';
        });
        html += '</ul>';
      }
      var m = c.msx.milestones || {};
      html += '<div style="margin-top:8px;">';
      html += '<span class="ctx-stat blue">Milestones: ' + (m.total||0) + '</span>';
      if (m.onTrack) html += '<span class="ctx-stat green">On Track: ' + m.onTrack + '</span>';
      if (m.atRisk) html += '<span class="ctx-stat yellow">At Risk: ' + m.atRisk + '</span>';
      if (m.blocked) html += '<span class="ctx-stat red">Blocked: ' + m.blocked + '</span>';
      if (m.completed) html += '<span class="ctx-stat green">Done: ' + m.completed + '</span>';
      html += '</div>';
    } else {
      html += '<p style="opacity:.5">No MSX data</p>';
    }
    html += '</div>';

    // WorkIQ Column
    html += '<div class="ctx-col"><h4>🔍 WorkIQ Activity</h4>';
    if (c.workiq) {
      var eng = c.workiq.engagementLevel || 'Unknown';
      var engClass = eng === 'High' ? 'green' : eng === 'Medium' ? 'yellow' : 'red';
      html += '<span class="ctx-stat ' + engClass + '">Engagement: ' + eng + '</span>';
      if (c.workiq.keyActivities && c.workiq.keyActivities.length) {
        html += '<div style="margin-top:6px;font-size:11px;color:#94a3b8;">Key Activities:</div><ul>';
        c.workiq.keyActivities.slice(0, 3).forEach(function(a) {
          html += '<li>' + esc(a.length > 120 ? a.substring(0, 120) + '...' : a) + '</li>';
        });
        html += '</ul>';
      }
      if (c.workiq.asks && c.workiq.asks.length) {
        html += '<div style="font-size:11px;color:#94a3b8;">Asks:</div><ul>';
        c.workiq.asks.slice(0, 3).forEach(function(a) { html += '<li>' + esc(a) + '</li>'; });
        html += '</ul>';
      }
    } else {
      html += '<p style="opacity:.5">No WorkIQ data</p>';
    }
    html += '</div>';

    html += '</div></div>'; // close ctx-row, ctx-customer
  });
  body.innerHTML = html;
}

function toggleCtx() {
  var body = document.getElementById('ctxBody');
  var arrow = document.getElementById('ctxArrow');
  body.classList.toggle('open');
  arrow.classList.toggle('open');
}

// ═══════════════════════════════════════════════════════════════════════════
// UTILS
// ═══════════════════════════════════════════════════════════════════════════
function fmt(n) {
  if (n >= 1e9) return (n/1e9).toFixed(1) + 'B';
  if (n >= 1e6) return (n/1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n/1e3).toFixed(1) + 'K';
  return String(Math.round(n));
}

function bulletList(items) {
  if (!items || items.length === 0) return '<p style="opacity:.5">—</p>';
  return '<ul>' + items.map(function(i) { return '<li>' + esc(i) + '</li>'; }).join('') + '</ul>';
}

function hatSection(cls, label, items) {
  if (!items || items.length === 0) return '';
  return '<div class="hat-section ' + cls + '"><div class="hat-label">' + label + '</div>' +
    '<ul>' + items.map(function(i) { return '<li>' + esc(i) + '</li>'; }).join('') + '</ul></div>';
}

function emptyState(msg) {
  return '<div class="empty-state"><div class="icon">📝</div>' + msg + '</div>';
}

function showToast(msg) {
  var t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(function() { t.classList.remove('show'); }, 2500);
}
</script>
</body>
</html>`;

// ── Write output ────────────────────────────────────────────────────────────
if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });
const outputFile = path.join(OUTPUT_DIR, `Analysis-Dashboard-${dateLabel}.html`);
fs.writeFileSync(outputFile, html, 'utf-8');

console.log(`✅ Analysis Dashboard generated`);
console.log(`   Output: ${outputFile}`);
console.log(`   Size: ${(Buffer.byteLength(html) / 1024).toFixed(1)} KB`);
console.log(`   Customer context: ${customerContextData.length} account(s) matched`);
if (msxData) console.log(`   MSX data: embedded`);
if (workiqData) console.log(`   WorkIQ data: embedded`);
