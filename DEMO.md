# Strata — demo storyboard (~75s)

**Goal:** land all four selling points in order of novelty — **review → fix (the wedge) → multimodal → speed** — mapped to Track 1 (Multiverse Agents) and Track 3 (Enterprise Impact). Record at 1440×900, dark UI, no notifications/tabs visible.

## Pre-flight
- `backend/.env`: `FORCE_SIMULATION=false`, real `CEREBRAS_API_KEY`, and `OPENROUTER_API_KEY` (for the measured GPU pace car + live Speed Race). Nav badge should read **"Cerebras · Gemma 4 live"**.
- `python -m playwright install chromium` (so UXAgent records a real interaction for the multimodal beat).
- Demos ready: **AI Checkout** (the review→fix→green hero), **SlopShop** (multimodal hero). Warm the **Speed Race** tab once so the first run is instant.
- The **Speed HUD** sits in the nav the whole time — Cerebras tok/s vs GPU, always on screen.

## The script (5 acts)

**Act 1 — The setup + the speed gap (0:00–0:12)**
- Land on the homepage. Headline: *"Review the code your AI just wrote. Then fix it."* Click the **AI Checkout** demo — "a checkout feature an AI agent just one-shotted."
- The dashboard opens on the **Swarm** tab; the orchestration graph lights up — Supervisor pulses, then Wave 1 fans out. The **aggregate-throughput HUD spikes past ~10,000 tok/s**; the nav **Speed HUD** shows Cerebras vs the measured GPU pace.
- *Say:* "Run Strata after every AI coding session. Nine Gemma-4 agents review the whole repo in parallel on Cerebras — and the speed gap to a GPU is on screen the entire time."

**Act 2 — Real coordination (0:12–0:24)**
- Stay on Swarm. The **Supervisor plan** card names the hotspot files; edges pulse as **handoffs** fire; the coordination feed streams ("Supervisor → VulnAgent: focus config.py", "Verifier: confirmed 5, dropped 1").
- Glance at the findings: hardcoded Stripe + OpenAI keys, SQL injection, debug mode on, a bare except — the classic AI-generated tells.
- *Say:* "A Supervisor plans the run; a Verifier adversarially checks the others and drops false positives. Agents collaborating — not just running side by side."

**Act 3 — THE WEDGE: it fixes the code (0:24–0:44)**
- Open the **Fix** tab → click **Apply all & verify**.
- Patches stream live: each fix goes **proposed → applied → verified**. Then the payoff banner: **health climbs 76 (C) → 100 (A)**, **"5 issues resolved · 5 verified · 0 regressions."**
- Hover **Download patch** / **Open PR**.
- *Say:* "This is the part nobody else does. The FixerAgent patches every confirmed issue, then Strata re-runs the entire analysis to *prove* each fix landed — zero regressions — and the health score climbs to green. Ship it as a PR or a patch."

**Act 4 — Multimodal (0:44–0:58)**
- Open a new run on **SlopShop** → **Vision** tab. Show the three modality chips (code · image · video).
- Show the **annotated screenshot** (numbered regions on the real render), then scrub the **interaction recording** filmstrip and read the temporal critique ("layout shift on load").
- *Say:* "One model, three modalities — Gemma 4 reads the code, sees the screenshots, and reviews a recorded interaction frame by frame."

**Act 5 — The speed payoff + close (0:58–1:15)**
- Jump to the **Speed Race** tab → **Run the race**. Same prompt, two lanes.
- The **Cerebras lane finishes** while the GPU lane is still mid-paragraph — "✓ Done — GPU still generating", then the **"N× faster"** headline.
- *Say:* "Same prompt, same model family. Cerebras is done before the GPU writes a sentence. That's why a review-*and-fix* loop you run after every session feels instant — and why it's only practical on Cerebras."
- End on the AI Checkout **green health score** + "resolved · verified · 0 regressions."

## Notes
- **Track 3 (Enterprise) cut:** same flow, narrate value — "every team now ships AI-written code daily; Strata is the automated post-flight review that catches the secrets, injections and slop *and fixes them* before they reach `main`, with an auditable re-verification trail and a PR."
- If a live call ever stalls, the grounded simulation keeps the demo dramatic and on-time — the AI Checkout fix loop climbs **76 → 100** even fully offline. Never a dead screen.
- For the side-by-side latency shot the brief recommends, the **Speed Race** *is* that shot — record it full-screen for the thumbnail.
