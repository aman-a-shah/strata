<div align="center">

# 🜨 Strata

### The post-flight review for AI-written code: a nine-agent Gemma 4 swarm that reviews, **fixes**, and re-verifies your repo — and only Cerebras makes it instant.

**Run it after every AI coding session.** The swarm finds what your AI agent left behind, **patches it, and proves each fix** by re-running analysis — then hands you a PR or a downloadable patch.

**9 coordinating AI agents · Gemma 4 on Cerebras · text + image + video · live GPU race · fix & re-verify**

*Built for the Cerebras × Google DeepMind Gemma 4 Hackathon — Track 1 (Multiverse Agents) + Track 3 (Enterprise Impact).*

</div>

---

## The three things that make it win

- **🤝 Multi-agent** — not a parallel batch job, a *coordinated swarm*. A **Supervisor** plans the run and dispatches the specialists in waves; a **Verifier** adversarially cross-checks their findings and drops false positives. Watch the orchestration graph light up with live handoffs and a streaming coordination feed.
- **👁️ Multimodal** — one model, three modalities: Gemma 4 reads **code & copy** (text), **architecture diagrams + UI screenshots** (image), and a **scripted interaction recording** sampled to an image sequence (video) for a *temporal* UX critique.
- **⚡ Speed** — Cerebras vs GPU is shown **everywhere**: a persistent Speed HUD in the nav, a measured **pace car** (one real GPU call calibrates the comparison), the swarm panel's live throughput, and a full side-by-side **Speed Race**. Same prompt, same model family — Cerebras finishes in a few hundred ms while the GPU lane is still on its first paragraph. The reason a 9-agent **review-and-fix loop** can finish before you've read the repo name.

> **The wedge: it doesn't just flag — it fixes.** A **FixerAgent** writes anchor-validated patches for the confirmed findings, Strata **applies them in memory and re-runs the entire analysis** to prove each one resolved the issue with **zero regressions**, and the health score climbs to green in front of you. Ship the fixes as a **GitHub PR** or a **downloadable patch**. Reviewing + fixing a fresh AI changeset is exactly the kind of fast, repeated loop where Cerebras speed actually matters.

## What it does

Point Strata at any GitHub repo (or upload a ZIP) and a coordinated swarm of nine Gemma 4 agents analyzes every dimension of the codebase, streaming results into a live dashboard as they work:

| Agent | Role |
|---|---|
| 🧭 **Supervisor** | Plans the run — ranks hotspot files, assigns each specialist a focus, dispatches the swarm in waves *(coordination)* |
| 🗺️ **MapperAgent** | Architecture & dependency graph, data flows — reads README diagrams with Gemma 4 **vision** |
| 🐛 **BugHunter** | Correctness defects beyond the linter — race conditions, async bugs, null paths |
| 🔐 **VulnAgent** | Secrets, injection, broken auth, OWASP Top 10 — every finding mapped to a CWE |
| 🧱 **DebtAgent** | God objects, circular deps, duplication & complexity, scored in engineer-days |
| 🖥️ **UXAgent** | Renders the app in a **real headless browser**, screenshots desktop + mobile, **records a scripted interaction**, and critiques both with **vision** — "AI slop", low contrast, weak hierarchy, jank, layout shift |
| ✂️ **RefactorAgent** | Consumes the swarm's **confirmed** findings → concrete before/after rewrites as line-aligned diffs |
| 🛡️ **Verifier** | Adversarially re-checks every finding — **confirms**, **downgrades**, or **drops** false positives with a rationale *(collaboration)* |
| 📦 **ContextExporter** | Synthesizes an LLM-ready context package: Markdown, JSON, board-ready PDF, and a paste-anywhere blob |

The output is a live **orchestration graph**, a composite **health score (0–100)**, an interactive **dependency graph**, a filterable **findings explorer** (with verifier verdicts), line-aligned **refactor diffs**, an annotated **interface + interaction review**, a **debt heatmap**, the head-to-head **Speed Race**, and a one-click **context export**.

### Flagship surfaces

- **Swarm** — the live **orchestration graph**: Supervisor → specialists → Verifier → ContextExporter, with edges that pulse on each handoff, per-node throughput, a running **coordination feed** ("Supervisor → BugHunter: focus auth.py", "Verifier dropped 2 false positives"), and the aggregate-throughput HUD.
- **Speed Race** — fire the *same* prompt at Gemma 4 on Cerebras and on a GPU provider simultaneously; two columns stream side by side. Cerebras crosses the line while the GPU lane is still generating.
- **Vision** — three modalities in one view: the architecture diagram Gemma read, the annotated UI screenshots (numbered regions on the real render), and the **interaction recording** (a playable filmstrip) with its temporal critique.
- **Fix** — one click (*Apply all & verify*) sends the confirmed findings to the **FixerAgent**, streams each patch as it's *proposed → applied → verified*, shows the **health score climbing** (e.g. 76 C → 100 A) with a resolved/regressions headline, and lets you **Download patch** or **Open PR**. Every fix is re-verified by re-running static analysis on the patched code — no blind trust.

  Live capture + recording needs Playwright (`python -m playwright install chromium`; static sites need no project install). Try the bundled **SlopShop** demo for an instant interface + interaction review.

## How the swarm coordinates

This is a *coordinated* multi-agent system, not a parallel batch:

1. **Plan** — the **Supervisor** (a Gemma 4 call) reads the repo map + static signals and produces a plan: hotspot files and a per-agent focus. It dispatches the swarm.
2. **Wave 1** — Mapper, BugHunter, VulnAgent, DebtAgent and UXAgent fan out concurrently.
3. **Wave 2** — RefactorAgent and the **Verifier** consume Wave 1's *live* findings. The Verifier confirms / downgrades / drops each one; RefactorAgent drafts fixes only for confirmed high-severity issues.
4. **Synthesis** — ContextExporter assembles the verified result into the export package.

Every handoff and verdict streams to the UI as a coordination message and an animated graph edge.

## Why Cerebras is load-bearing

A nine-agent pipeline with a planning step and an adversarial verification pass needs dozens of LLM calls. On GPU infrastructure those run at ~95 tok/s with multi-second time-to-first-token — minutes per analysis, and the *coordination* (waves that depend on prior waves) makes sequential latency compound. On Cerebras, Gemma 4 runs at **~2,000 tok/s** per stream with **sub-400ms TTFT**, so the swarm's **aggregate throughput tops ~12,000 tok/s** and the whole run finishes in seconds. The **Speed Race** proves it live against a real GPU provider, and the dashboard shows measured TTFT, aggregate throughput, and a projected comparison. **Speed isn't a backend detail here — it's the reason the swarm can exist.**

## Architecture

```
            ┌──────────────── Frontend (React · Vite · D3 · Tailwind) ────────────────┐
            │  Landing · Live agent swarm · Health · Graph · Findings · Refactors ·    │
            │  Debt · Export      ⇅ WebSocket stream (events as they happen)           │
            └──────────────────────────────────┬──────────────────────────────────────┘
                                                │
            ┌───────────────────────────── FastAPI backend ───────────────────────────┐
            │                                                                          │
            │  Ingestion ── walk · GitHub tarball · ZIP · language detect              │
            │      │                                                                   │
            │  Static engine (always-on, deterministic, no LLM):                       │
            │      symbols → dependency graph (Tarjan cycles, god objects)             │
            │      security scan · bug heuristics · CVE match · debt scoring           │
            │      │                                                                   │
            │  Supervisor ── plans the run, dispatches the swarm                       │
            │      │   Wave 1: Mapper · BugHunter · Vuln · Debt · UX (asyncio.gather)  │
            │      │   Wave 2: Refactor + Verifier consume live findings               │
            │      │   Wave 3: ContextExporter synthesizes the verified result         │
            │      ▼                                                                    │
            │  CerebrasClient ── Gemma 4, structured outputs (strict JSON), vision,    │
            │      │             streamed TTFT  ·  race.py ── live GPU head-to-head     │
            │      └── no key?  → grounded simulation engine (fully functional)        │
            │                                                                          │
            │  Export ── Markdown · PDF (reportlab) · JSON · LLM context blob          │
            └──────────────────────────────────────────────────────────────────────────┘
```

**Dual-engine design.** A deterministic static-analysis layer *always* runs and produces real findings, a real import graph, and real metrics. The Gemma 4 agents enrich it with semantic reasoning. **With no API key, the agents gracefully simulate** — grounded entirely in the real static analysis — so the app is fully functional offline and the demo never depends on the network. Drop in a `CEREBRAS_API_KEY` and the same pipeline lights up with live Gemma 4 inference.

## Quick start

```bash
# 1. Install (Python 3.11+, Node 18+)
./scripts/setup.sh

# 2. Run (backend :8000, frontend :5173)
./scripts/dev.sh
#   → open http://localhost:5173
```

That's it — **no API key required**. Click the **QuickCart** demo for an instant, dramatic result.

### Going live with Gemma 4 on Cerebras

```bash
cp backend/.env.example backend/.env
# edit backend/.env and set:
CEREBRAS_API_KEY=csk-...
```
Restart `./scripts/dev.sh`. The nav badge flips to **“Cerebras · Gemma 4 live”** and every agent now runs real inference. No other changes needed — it's the OpenAI-compatible Chat Completions API (`gemma-4-31b`), with strict structured outputs and image inputs for vision.

**For a *live* Speed Race** (a real GPU lane instead of a calibrated simulation), add an [OpenRouter](https://openrouter.ai) key that serves Gemma on GPU:

```bash
OPENROUTER_API_KEY=sk-or-...
OPENROUTER_MODEL=google/gemma-3-27b-it   # a Gemma served on GPU
```

The Speed Race tab then streams both providers live, side by side. Without the key the race still runs against a calibrated simulated GPU lane (offline-safe).

### Sign in with GitHub (analyze your private repos)

Strata can authenticate you with GitHub and analyze any repo you have access to,
including private ones. It uses the standard OAuth web flow; the access token is
stored **server-side only** (an httponly session cookie), never exposed to the browser.

1. Register a free OAuth App at **https://github.com/settings/developers** → *New OAuth App*:
   - **Homepage URL:** `http://localhost:5173`
   - **Authorization callback URL:** `http://localhost:5173/api/auth/github/callback`
2. Copy the **Client ID**, generate a **Client Secret**, and put both in `backend/.env`:
   ```bash
   GITHUB_CLIENT_ID=Iv1_...
   GITHUB_CLIENT_SECRET=...
   ```
3. Restart `./scripts/dev.sh`. A **“Sign in with GitHub”** button appears in the nav — sign
   in, then pick any repo (public or private) from **Your repositories**, or paste a private
   repo URL directly into the analyze bar.

> Deploying somewhere other than localhost? Set `PUBLIC_URL` to that origin and update the
> OAuth App's callback URL to `<PUBLIC_URL>/api/auth/github/callback`.

### Production (single server)

```bash
./scripts/build.sh   # builds the frontend, serves everything from :8000
```

## Demo repositories

- **QuickCart** — a bundled synthetic "disaster repo" (always offline-safe) pre-seeded with ~25 findings across every dimension: hardcoded AWS/OpenAI keys, SQL injection, an unverified JWT, a god object, a circular dependency, and 5 CVE-laden dependencies. Guaranteed dramatic.
- **SlopShop** — a bundled static storefront full of "AI slop" (lorem ipsum, "Your Company" boilerplate, emoji icons, a stock gradient, low-contrast text) plus a hardcoded key and an XSS in `app.js`. Rendered live in a headless browser to showcase the **Interface** review.
- **pallets/flask**, **expressjs/express** — analyze real open-source repos live from GitHub.

## Testing

```bash
cd backend && .venv/bin/python -m pytest -q     # static analysis, pipeline, exports
cd frontend && npm run typecheck                # strict TS, zero errors
```

## Tech stack

**Backend** — Python · FastAPI · WebSockets · asyncio · Pydantic v2 · reportlab · OpenAI SDK (Cerebras endpoint)
**Frontend** — React 18 · TypeScript · Vite · TailwindCSS · D3-force · framer-motion · zustand
**Model** — Gemma 4 31B (multimodal) on Cerebras Inference

## Project layout

```
backend/strata/
  ingestion/   walker · github · zip · chunker (token-budgeted context)
  analysis/    symbols · graph_builder · security · bugs · dependencies · metrics · health · engine
  agents/      orchestrator · supervisor + 7 specialists + verifier · prompts · schemas · simulate · context
  race.py      live Cerebras-vs-GPU head-to-head (streaming, OpenRouter baseline)
  export/      markdown · pdf
  cerebras_client.py · models.py · main.py · store.py · config.py
frontend/src/
  views/       Landing · Dashboard · LiveAnalysis
  components/   AgentSwarm · ArchitectureGraph · HealthRing · Findings · Refactor · Debt · Speed · Export
  lib/          store (zustand) · api (REST + WS) · types · format
demo-repos/quickcart/   the synthetic disaster repo + architecture.png
```

---

<div align="center">
<sub>Strata — see every layer of your codebase, before it breaks.</sub>
</div>
