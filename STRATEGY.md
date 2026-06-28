# Strata — Hackathon Win Strategy

**Event:** Cerebras × Google DeepMind Gemma 4 — 24h hackathon.
**Targets:** Track 1 (Multiverse Agents · multi-agent + multimodal + speed · $2K) + Track 3 (Enterprise Impact · $1K).
**Thesis:** A 9-agent Gemma-4 swarm that reads a codebase like a senior team — architect, security, QA, designer, and a *verifier that checks their work* — coordinating across **code, diagrams, and screen-recordings**. Only Cerebras makes the swarm fast enough to feel instant (~4s vs minutes on GPU).

The three judged pillars must each become an undeniable on-screen artifact and one act of the 60s demo.

---

## A · SPEED — make it real, live, visceral
- **A1. Real GPU race** (hero): `baseline_client.py` (OpenRouter, Gemma-on-GPU, OpenAI-compatible) + token streaming on both clients. `/api/ws/race` fires one agent prompt at Cerebras **and** GPU simultaneously → two-column live race (tok/s, TTFT, finish line). Falls back to a calibrated sim lane if no OpenRouter key.
- **A2. Kill fake pacing** in live mode — gate `asyncio.sleep` behind `not client.available`. ✅ trivial, big.
- **A3. Live aggregate throughput HUD** — sum of in-flight agents' tok/s ("~14,000 tok/s across 9 agents").
- **A4. Real TTFT** (from streaming) surfaced per agent.
- **A5. Promote Speed** to an always-visible HUD + post-race measured result.

## B · MULTI-AGENT — real coordination + a visual that proves it
- **B1. Gemma Supervisor/Planner** step: ranks hotspots, assigns each specialist a focus, declares the DAG; streamed "planning" phase.
- **B2. Waved fan-out / real handoffs**: Wave 1 (Mapper/Bug/Vuln/Debt/UX) → Wave 2 (Refactor + Verifier consume *live* findings) → Wave 3 (Exporter).
- **B3. Verifier/Critic (9th agent)** — adversarially re-checks findings, drops false positives with rationale. The clearest "collaboration" signal.
- **B4. Live React-Flow orchestration graph** — Supervisor → specialists → Verifier → Exporter, edges pulse on handoff, token counts on nodes. Centerpiece (replaces static chip grid).
- **B5. Inter-agent message feed** — streamed coordination transcript.

## C · MULTIMODAL — add video, make all three undeniable
- **C1. Video modality** — scripted interaction recording in headless Chromium → frame-sampled multi-image sequence to Gemma w/ temporal prompt; playable recording in UI. (Gemma-4 API = text+image input; frame-sampling is the honest "video.")
- **C2. Unified Vision surface** — diagram + `image_insight`, annotated screenshots, interaction recording + temporal critique, side by side. "Three modalities, one model."
- **C3. Modality badges** (text · image · video) on agents.

## D · DEMO & NARRATIVE
- **D1. Deterministic Demo Mode** (offline-impressive; sim must look as fast as live).
- **D2. 60s storyboard**: Act 1 fan-out/speed → Act 2 swarm + verifier → Act 3 vision (3 modalities) → Act 4 GPU race payoff + health.
- **D3. README + positioning** for Track 1 + Track 3 (enterprise: security, knowledge mgmt, incident-style codebase X-ray).

---

## Build order
1. Contract: `models.py` + `WSEvent` + `types.ts` (AgentName supervisor/verifier; events plan/agent_message/handoff/verify/race_*; Race/Plan/Message models; SpeedComparison +ttft +race).
2. A2 kill pacing.
3. B backend (planner, verifier, waved orchestrator, messages).
4. A1/A4 race backend (baseline client, streaming, endpoint).
5. C1 video capture.
6. Frontend: orchestration graph, message feed, RaceView, aggregate HUD, vision surface, badges.
7. D demo + README + storyboard.

**Baseline at start:** backend 23 passed / 1 known-env failure (OAuth test w/ real creds); CEREBRAS key present; OpenRouter key TBD.
