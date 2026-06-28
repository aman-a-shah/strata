# Strata 2.0 — Post-flight for AI-written code · Hackathon Win Plan

> Your AI agent writes the code. **Strata's 9-agent Gemma-4 swarm reviews it, fixes it, and re-verifies the fix — in seconds, because it's on Cerebras.** Fast enough to run after *every* session. On a GPU it would take minutes, so you simply wouldn't.

Targets: **Track 1 (Multiverse Agents)** primary, **Track 3 (Enterprise Impact)** secondary.

---

## 1. The wedge — why this wins

- **Speed is now load-bearing.** You end an AI coding session constantly (many times a day). A 40s review kills the habit; a sub-5s review *becomes* the habit. The product only exists at Cerebras latency. That is exactly what the track rewards.
- **Timely, unsolved problem.** AI agents (Cursor, Copilot, Claude Code) generate 10× more code, 10× faster — unreviewed. Nobody has a great "check + fix what the AI just wrote" tool. Strata is that tool.
- **The fix loop multiplies the speed story.** Fixing means re-analyzing after every patch — dozens more inferences. "Fix-and-verify" is only viable at Cerebras speed. So both *new* features feed the speed narrative.
- **Multimodal stays native.** AI slop is most visible in the UI — we keep diagram/screenshot/interaction-recording vision and tie it to "AI-generated UI slop."
- **Two tracks, one build.** Track 1 = the agent swarm + speed + multimodal. Track 3 = "AI-code governance": every AI session reviewed + fixed + a PR opened, with an audit trail.

**One-liner:** *Ship AI-written code at AI speed — reviewed, fixed, and verified by a Gemma-4 swarm on Cerebras.*

---

## 2. The core loop (product flow)

```
AI agent writes code  ─▶  Strata reviews (9-agent swarm)  ─▶  Strata FIXES (Fixer + re-verify)  ─▶  Open PR / apply
        (GPU, slow)            seconds (Cerebras)               seconds (Cerebras)                  one click
                                     │                                  │
                          GPU lane falling behind everywhere ◀──────────┘  (measured, shown the whole time)
```

1. **Ingest** the AI's output — a whole repo, an upload, or (power mode) the *diff* of what just changed.
2. **Review** — the existing planned/waved/verified swarm, now with AI-slop-aware detectors.
3. **Fix** — FixerAgent turns each *verified* finding into an applicable patch; we apply it to a working copy, **re-run analysis to prove it's resolved with no regressions**, and watch the **health score climb**.
4. **Deliver** — open a GitHub PR, download a patch, or apply locally via the bridge.
5. **Speed, everywhere** — every AI output renders in two lanes: Cerebras fills instantly, the GPU lane visibly lags. A persistent HUD shows live tok/s, TTFT, speedup, and "time saved this session."

---

## 3. How it wins each criterion

| Track 1 criterion | How Strata 2.0 nails it |
|---|---|
| **Agent collaboration** | Supervisor plans → specialists fan out → Verifier cross-checks → **Fixer patches → re-Verify confirms**. A real plan→act→verify→fix→re-verify loop, not a batch. |
| **Multimodal** | Gemma 4 reads code (text), diagrams + UI screenshots (image), and an interaction recording (video) — and flags AI-generated UI slop specifically. |
| **Speed in action** | Load-bearing (run-every-session) + omnipresent dual-lane (Cerebras vs GPU side-by-side) + the fix-verify loop that's only viable when fast. Measured, not projected. |
| **Innovation** | "Review-and-fix the AI's code" is a fresh category; the verified auto-fix loop is novel. Enterprise governance angle (Track 3). |

---

## 4. Workstream F — The Fix Engine (capability 1)

The headline new feature. Turns Strata from *advisor* into *fixer*.

### F1 · FixerAgent (new agent)
- Replaces/extends RefactorAgent to emit **applicable** patches, not illustrative before/after.
- **Input:** the *verified* findings (post-Verifier) + the real file content (full file or a generous span) from the bundle.
- **Output (strict schema):** per fix → `{ finding_id, file, strategy: "replace_span"|"full_file", anchor_lines, original_code, new_code, explanation, confidence }`. Exact span replacement is far more reliable than asking the LLM for unified-diff text.
- Files: `agents/agents.py` (FixerAgent), `agents/prompts.py` (FIXER), `agents/schemas.py` (FIX_SCHEMA), `models.py` (`Fix`, `FixResult`), `agents/simulate.py` (grounded sim fixes — extend the existing refactor templates: secret→env, SQLi→parameterized, bare-except, `==`→`===`, god-object split).

### F2 · Patch application + working copy
- New `fix_engine.py`: copy the cloned/extracted repo to a temp **`fixed/`** dir, apply each fix by **anchor-validated line-span replacement** (verify `original_code` still matches before writing; fuzzy-locate or skip on drift). Returns applied/failed per fix + the new file contents.

### F3 · Re-verify loop (the speed showcase)
- After applying: **re-run static analysis** on `fixed/` (fast, deterministic) → confirm the finding's signature is gone **and no new finding appeared** (regression guard). Optionally re-run the relevant specialist agent on the patched span for semantic confirmation.
- Recompute **health** → emit the **before→after delta** (e.g. 47 → 78).
- New WS events: `fix_proposed`, `fix_applied`, `fix_verified`, `fix_failed`, `health_delta`.
- This is the multi-agent + speed moment #2: apply → re-verify, many extra calls, all fast.

### F4 · Run tests if present (credibility, demo-gated)
- If a test command is detectable (pytest / `npm test`), run pre/post in a time-boxed sandbox; show "tests still green." Gate behind a setting; demo-repos only (arbitrary repo tests are unsafe/flaky).

### F5 · Delivery
- `GET /api/report/{id}/patch` → unified diff (difflib between original and `fixed/`).
- **Open PR** (Track 3 gold): use the existing GitHub OAuth token → create branch, commit fixes, open PR. `POST /api/report/{id}/pr`.
- Local apply via the bridge (F-stretch) or "download patch & `git apply`."

### F6 · Frontend "Fix" surface
- New **Fix** tab (rename Refactors → Fixes). Each fix = an applicable diff (reuse `DiffView`/`highlight.ts`) with status chips (proposed → applied → **verified ✓** / failed).
- A master **"Apply all & verify"** button streams the fix-verify loop live; the **health ring animates upward** (before→after); a count "7 issues resolved, 0 regressions."
- Delivery buttons: **Open PR · Download patch · Copy**.

### F-stretch · Editor / local bridge
- Thinnest viable: a tiny local CLI **`strata-connect`** (localhost WebSocket) that exposes the real working tree, applies patches to it, and can open files — web app gets a "Connect local repo" button + "review uncommitted changes."
- OR a minimal **VSCode extension** that calls the backend and applies returned patches via the workspace-edit API.
- Given time: ship a working `strata apply strata.patch` CLI + a roadmap slide for the extension, unless time is plentiful.

---

## 5. Workstream G — Speed Everywhere (capability 2)

Make the Cerebras-vs-GPU gap omnipresent and **measured**, using the user's pattern: *Cerebras fills first, you watch the GPU lane crawl in behind it.*

### G1 · GPU "pace car" (real, calibrating)
- At analysis start, fire 1–2 representative prompts (e.g. the Supervisor + one specialist) at the GPU provider **in parallel**, streaming, to capture **real measured** TTFT + tok/s for *this* session. Emit `pace` events. Cheap (1–2 calls), honest (drives the ghosts with real data).

### G2 · Dual-lane primitive (reusable component)
- `<DualLane cerebras gpu />` — Cerebras output filled; GPU lane fills progressively at the measured rate; shows "GPU Xs behind" + a speedup badge. Used in the completion summary, findings-over-time, and the fix loop.

### G3 · Ghost swarm on the orchestration graph
- In `SwarmGraph`, render translucent "GPU" progress per node advancing at the measured GPU rate. As Cerebras nodes flip to done, the ghosts are visibly stuck: **"A GPU swarm would be on agent 2 of 9 right now."**

### G4 · Global Speed HUD (nav, always visible)
- Live aggregate tok/s, TTFT (Cerebras vs GPU), current speedup, and a running **"time saved this session"** counter that accumulates across review + fix.

### G5 · Completion & fix summaries lead with measured speed
- "Reviewed + fixed in **6.2s** · same run on GPU ≈ **3m 40s** (measured 18× TTFT / 21× throughput). You did this after a 2-minute coding session."

### G6 · Race tab — keep, sharpen
- Run the actual representative workload; label honestly (**Gemma 4 31B on Cerebras vs comparable Gemma on GPU/OpenRouter**); make it the explicit deep-dive.

### G7 · Unify the number
- One methodology. **Measured** everywhere possible; clearly **"projected"** where modeled. Kill today's inconsistent projected speedups.

---

## 6. Workstream H — Make the review better + "review changes" mode

- **H1 · AI-slop / AI-code detectors.** Add prompts/heuristics for *signatures of AI-written code*: hallucinated/nonexistent imports & APIs, TODO/stub bodies, over-commenting, duplicated boilerplate, inconsistent patterns, made-up config, LLM-typical security anti-patterns. Makes the "post-AI-session" framing concrete and differentiated.
- **H2 · End-to-end traceability.** finding → fix → re-verify, all linked by `finding_id`.
- **H3 · "Review changes" mode.** After an AI session you care about the *new* code, not the whole repo. Add a diff-scoped ingestion: changed files / `git diff` vs HEAD (via the bridge) or a "simulate an AI changeset" path for the web demo. Faster + more relevant + more repeatable → reinforces the loop.
- **H4 · Entry reframe.** Landing/hero copy: "Just finished an AI coding session? Run Strata." Demo repos reframed as "what an AI agent generated."

---

## 7. Workstream I — Delivery & enterprise (Track 3)
- GitHub PR creation (F5) + downloadable patch + audit-style summary export (who/what/when fixed).
- Framing: AI-code governance — every AI session reviewed + fixed before merge; security/compliance guardrails; knowledge capture.

---

## 8. Workstream J — Demo, narrative, video, social

**60-second video (4 acts):**
1. **0–12s** — "An AI agent just wrote 600 lines. Is it safe?" Show the changeset; click Review. Swarm fans out, **ghost GPU lane already falling behind**, HUD spikes.
2. **12–28s** — Coordination: plan → specialists → Verifier drops false positives → AI-slop + secrets + SQLi surfaced. Multimodal: UI slop caught via vision.
3. **28–44s** — **"Fix all."** Patches apply, **re-verify** confirms, **health climbs 47→81**, "0 regressions," **Open PR**.
4. **44–60s** — Speed Race payoff: same prompt, Cerebras done while GPU crawls. Close: *"You'd never review every AI session at GPU speed. At Cerebras speed, you can't afford not to."*

- README/positioning rewrite around "post-flight for AI code."
- X + Discord post copy (Track 2 bonus).
- Honesty notes: model parity (Gemma 4 vs comparable Gemma on GPU), measured vs projected labeling, fixes are verified + reversible.

---

## 9. New backend contract (summary)
- **Models:** `Fix`, `FixResult`, `HealthDelta`, extend `SpeedComparison`/add `PaceTiming`.
- **WS events:** `pace`, `fix_proposed`, `fix_applied`, `fix_verified`, `fix_failed`, `health_delta`.
- **Endpoints:** `POST /api/report/{id}/fix` (run fix+verify loop, streamed), `GET /api/report/{id}/patch`, `POST /api/report/{id}/pr`.
- **Frontend store:** fix state machine + pace/ghost timings; types mirrored in `types.ts`.

---

## 10. Sequencing, cut-lines, risk

**P0 (must — the new story):** F1–F3 (fix + re-verify loop), F6 (Fix UI + health-climb), G1 (pace car) + G3 (ghost swarm) + G4 (HUD) + G5 (summaries), H3 (review-changes mode minimal), J (demo + README). Each step leaves a working app.
**P1 (high):** F5 (Open PR + patch), G2 (dual-lane primitive broadly), H1 (AI-slop detectors), G6/G7 (race honesty + unified number).
**P2 (stretch):** F-stretch (bridge/VSCode), F4 (test running), ghosts literally everywhere.

**Risk register**
- *Bad auto-fix* → only fix **verified** findings; **anchor-validate** before writing; **re-verify + regression guard**; conservative templates; "review before apply" default; everything reversible (patch).
- *Double inference cost / rate limits* → pace car is 1–2 real calls; ghosts modeled from measured; hero moments only.
- *Time* → cut P2, then P1; P0 alone is a complete, winning demo.
- *Live network during demo* → keep the grounded simulation fallback for review **and** fix (existing strength) so the demo never dies.

---

## 11. Open forks (need your call)
1. **Fix delivery depth:** PR + downloadable patch (self-contained, recommended) — and/or local bridge — and/or full VSCode extension?
2. **Default entry:** whole-repo review vs "review the changes/diff" as the headline mode?
3. **GPU lane fidelity:** real **pace car → measured ghosts** (cheap + honest, recommended) vs real GPU calls everywhere (costly)?
4. **Scope of "make it better":** how much of H1 (AI-slop detectors) is in P0 vs P1?
