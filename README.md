# 🔬 Ravi's BS Meter

**Multi-Framework Idea Analysis — Cut Through the Noise**

A strategic analysis tool that applies four rigorous thinking frameworks to stress-test any idea, proposal, pitch deck, or strategic document. Powered by Azure OpenAI, it forces structured examination from every angle — surfacing risks that optimism bias hides, separating belief from evidence, and stress-testing reasoning chains.

> _"This is not a summary tool. This is a **critical thinking engine** that cuts through surface-level reasoning."_

![Dashboard Screenshot](docs/screenshot-placeholder.png)

---

## 🧠 The Four Frameworks

| # | Framework | Author | What It Does |
|---|-----------|--------|-------------|
| 1 | **Six Thinking Hats** | Edward de Bono | Examines the idea from 6 distinct angles: facts, emotions, risks, benefits, alternatives, and meta-process |
| 2 | **Five Whys + So What** | Toyota / Root Cause | Chains "Why?" 5 levels deep to find root cause, then "So What?" 5 levels up to surface implications |
| 3 | **Pre-Mortem** | Gary Klein | Assumes the idea **already failed** and works backward to identify why — surfaces risks optimism bias hides |
| 4 | **Minto Pyramid** | Barbara Minto | Structures thinking pyramid-style: conclusion first → supporting arguments → evidence. Separates belief from evidence |

### Why These Four?

Together they create a complete analytical cycle:
- **Five Whys** tells you _why_ this matters (bull case / thesis)
- **Pre-Mortem** tells you _why this could fail_ (bear case / antithesis)
- **Six Hats** forces you to examine from _every angle_ (comprehensive review)
- **Minto Pyramid** forces you to _communicate_ the conclusion clearly (synthesis)

---

## 🚀 Quick Start

### Prerequisites

- **Node.js** 18+ (LTS recommended)
- **Azure OpenAI** deployment with `DefaultAzureCredential` access (or any OpenAI-compatible endpoint)
- Azure CLI logged in (`az login`) or other Azure credential provider

### Install

```bash
git clone https://github.com/krscrest/ravis-bs-meter.git
cd ravis-bs-meter
npm install
```

### Configure

```bash
cp .env.example .env
# Edit .env with your Azure OpenAI endpoint and deployment name
```

| Variable | Required | Description |
|----------|----------|-------------|
| `AZURE_OPENAI_ENDPOINT` | ✅ | Your Azure OpenAI resource URL |
| `AZURE_OPENAI_DEPLOYMENT` | ❌ | Model deployment name (default: `gpt-4o`) |
| `AZURE_OPENAI_API_VERSION` | ❌ | API version (default: `2024-12-01-preview`) |
| `PORT` | ❌ | Server port (default: `3456`) |

### Run

```bash
# Start the interactive server
npm start
# → Open http://localhost:3456
```

1. **Paste** your idea, proposal, or pitch text into the input box
2. Click **🔍 Analyze**
3. Watch real-time progress as Azure OpenAI runs all 4 frameworks
4. Review the results in the interactive dashboard

### Generate from Existing Analysis

```bash
# Generate dashboard from an existing analysis JSON
npm run generate

# Try the included sample
npm run demo
```

---

## 📂 Project Structure

```
ravis-bs-meter/
├── analysis-server.js              # HTTP server + Azure OpenAI analysis engine
├── generate-analysis-dashboard.js  # Self-contained HTML dashboard generator
├── AGENT-RUNBOOK.md                # AI agent instructions (for Copilot CLI integration)
├── package.json
├── .env.example                    # Environment variable template
├── .gitignore
├── LICENSE                         # MIT
├── analysis_output/                # Generated dashboards and analysis JSON
│   └── .gitkeep
├── sample/
│   └── analysis-sample.json        # Example analysis with full 4-framework output
└── docs/
    └── (screenshots, architecture diagrams)
```

---

## 🏗️ Architecture

```
┌──────────────────────────────────────────────────────────────────┐
│                     Browser (localhost:3456)                       │
│  ┌──────────────────────────────────────────────────────────┐     │
│  │  📝 Idea Input (text / file upload / drag & drop)         │     │
│  │  🔍 Analyze button → POST /api/analyze                    │     │
│  │  📊 Real-time progress polling (GET /api/progress)        │     │
│  └──────────────────────────────────────────────────────────┘     │
└───────────────────────────┬──────────────────────────────────────┘
                            │
                            ▼
┌──────────────────────────────────────────────────────────────────┐
│                    analysis-server.js                              │
│  ┌────────────┐  ┌────────────┐  ┌────────────┐  ┌────────────┐ │
│  │ Six Hats   │  │ Five Whys  │  │ Pre-Mortem │  │   Minto    │ │
│  │ (de Bono)  │  │ + So What  │  │  (Klein)   │  │ (Pyramid)  │ │
│  └─────┬──────┘  └─────┬──────┘  └─────┬──────┘  └─────┬──────┘ │
│        └───────────────┬┴───────────────┴───────────────┘        │
│                        ▼                                          │
│              Azure OpenAI (gpt-4o)                                │
│              DefaultAzureCredential                               │
└───────────────────────────┬──────────────────────────────────────┘
                            │
                            ▼
┌──────────────────────────────────────────────────────────────────┐
│                generate-analysis-dashboard.js                      │
│  analysis JSON → self-contained HTML dashboard                    │
│  (no external CSS/JS/fonts — works completely offline)            │
└───────────────────────────┬──────────────────────────────────────┘
                            │
                            ▼
              analysis_output/Analysis-Dashboard-{date}.html
              (open in any browser, share as a file)
```

### Key Design Decisions

- **Self-contained HTML**: Every generated dashboard is a single `.html` file with zero external dependencies. Share it as an email attachment, open it on an airplane — it just works.
- **Server + Static dual mode**: The dashboard works both as a live server app (with real-time analysis) and as a static HTML file (for sharing results).
- **Async analysis with polling**: Analysis runs server-side with progress updates. The UI polls `/api/progress` to show real-time step-by-step progress.
- **Environment-based config**: All Azure endpoints and paths are configured via environment variables — no secrets in code.

---

## 🎯 Dashboard Layout

```
┌─────────────────────────────────────────────────────────────────┐
│  🔬 Ravi's BS Meter                                             │
│  Multi-Framework Idea Analysis — Cut Through the Noise          │
├─────────────────────────────────────────────────────────────────┤
│  📝 IDEA INPUT (editable textarea + file upload + drag & drop)  │
│  [📁 Upload] [✕ Clear] [🔍 Analyze] [🔄 Refresh]               │
├─────────────────────┬──────────────────┬────────────────────────┤
│  🎯 Bull Case       │  💀 Pre-Mortem   │  🎩 Six Thinking Hats  │
│  Five Whys +        │  Gary Klein      │  Edward de Bono        │
│  So What            │  Method          │                        │
│                     │                  │  ⬜ White (Facts)       │
│  Why → Why → Why →  │  Failure stmt    │  ❤️ Red (Emotions)     │
│  → Why → ROOT CAUSE │  Failure modes   │  ⬛ Black (Risks)      │
│                     │  Hidden risks    │  🟨 Yellow (Benefits)  │
│  So What → So What  │  Warning signs   │  🟩 Green (Creative)   │
│  → ULTIMATE IMPACT  │  Mitigations     │  🟦 Blue (Process)     │
├─────────────────────┴──────────────────┴────────────────────────┤
│  🔺 Minto Pyramid — Barbara Minto (Full Width)                  │
│  Governing Thought → Key Arguments → Evidence                   │
│  Separation Check: "What we believe vs. what evidence says"     │
└─────────────────────────────────────────────────────────────────┘
```

---

## 📡 API Reference

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/` | Serves the latest dashboard HTML |
| `POST` | `/api/analyze` | Starts analysis. Body: `{ "idea": "your text" }`. Returns `202 Accepted` |
| `GET` | `/api/progress` | Returns `{ status, step, pct }` for polling during analysis |
| `GET` | `/api/status` | Returns current state: latest analysis, in-progress status, config check |
| `POST` | `/api/refresh` | Regenerates dashboard HTML from the latest analysis JSON |

### Example: Trigger Analysis via cURL

```bash
curl -X POST http://localhost:3456/api/analyze \
  -H "Content-Type: application/json" \
  -d '{"idea": "We should adopt a four-day work week to improve productivity and retention."}'
```

---

## 🔧 Advanced: Customer Context Enrichment

The BS Meter can optionally enrich its analysis with real customer data. When the idea text mentions a customer name, the tool automatically pulls in:

- **CRM Pipeline** data (opportunities, deal stages, forecast)
- **Engagement Activity** (recent activities, team asks, engagement level)
- **Revenue Data** (monthly ACR trends, top service pillars)

Configure via environment variables:

```bash
DATA_DIR=./customers/data        # Directory with msx/ and workiq/ subdirs
ACCOUNT_CSV=./customers/acr.csv  # Customer account list CSV
ACR_CSV=./customers/acr.csv      # Revenue data CSV
```

This is entirely optional — the tool works perfectly without customer data.

---

## 🤖 AI Agent Integration

The BS Meter is designed to work with AI coding assistants like GitHub Copilot CLI. The `AGENT-RUNBOOK.md` file contains structured instructions that an AI agent can follow to run the full analysis pipeline.

```
# Tell your AI assistant:
"Analyze this idea using AGENT-RUNBOOK.md"
```

The agent will:
1. Read the idea text
2. Run all 4 framework analyses
3. Save the analysis JSON
4. Generate the HTML dashboard

---

## 📋 Analysis JSON Schema

```json
{
  "idea": "The raw idea text",
  "timestamp": "ISO 8601 timestamp",
  "sixHats": {
    "white": ["facts..."],
    "red": ["emotions..."],
    "black": ["risks..."],
    "yellow": ["benefits..."],
    "green": ["alternatives..."],
    "blue": ["conclusions..."]
  },
  "fiveWhys": {
    "whyChain": ["Why 1...", "Why 2...", "...", "ROOT CAUSE: ..."],
    "soWhatChain": ["So what 1...", "...", "ULTIMATE IMPLICATION: ..."]
  },
  "premortem": {
    "failureStatement": "It is 12 months later...",
    "failureModes": ["mode 1", "mode 2", "..."],
    "hiddenRisks": ["risk 1", "risk 2", "risk 3"],
    "warningSigns": ["sign 1", "sign 2", "sign 3"],
    "mitigations": ["action 1", "action 2", "..."]
  },
  "mintoPyramid": {
    "governingThought": "One-sentence conclusion",
    "keyArguments": [
      { "argument": "...", "evidence": ["...", "..."] }
    ],
    "separationCheck": "Where belief differs from evidence"
  }
}
```

See `sample/analysis-sample.json` for a complete working example.

---

## 🎨 Visual Design

- **Dark theme** — teal/dark cyan background with clean white text
- **Responsive** — works on desktop, tablet, and mobile
- **Print-friendly** — prints with white background and proper contrast
- **Self-contained** — zero external dependencies (no CDN, no web fonts)
- **Drag & drop** — drop `.txt`, `.md`, `.csv`, `.json` files directly onto the input area

---

## 🙏 Credits & Frameworks

| Framework | Creator | Book/Paper |
|-----------|---------|------------|
| Six Thinking Hats | Edward de Bono | _Six Thinking Hats_ (1985) |
| Five Whys | Taiichi Ohno / Toyota | _Toyota Production System_ (1988) |
| Pre-Mortem | Gary Klein | _The Power of Intuition_ (2004) |
| Minto Pyramid | Barbara Minto | _The Pyramid Principle_ (1987) |

---

## 📄 License

MIT License — see [LICENSE](LICENSE) for details.

Built with ❤️ by [Ravi Sudhakar Kambhampati](https://github.com/krscrest) — ravisk@outlook.com
