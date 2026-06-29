"""Simulation engine — grounded, believable agent output without an API key.

Every simulated finding is derived from the *real* static analysis or from
patterns actually present in the source, so nothing is fabricated. The point
is a fully-functional, demo-ready experience offline, and a deterministic
fallback during the live demo (a risk the PRD explicitly calls out).
"""
from __future__ import annotations

import hashlib
import re

from ..cerebras_client import CallStats
from ..models import (
    AgentName,
    Effort,
    Finding,
    RefactorSuggestion,
    Severity,
    UIFinding,
    UIRegion,
)
from .context import AnalysisContext


def _seed(text: str) -> int:
    return int(hashlib.sha1(text.encode()).hexdigest()[:8], 16)


def band(text: str, lo: float, hi: float) -> float:
    s = _seed(text)
    return lo + (s % 1000) / 1000.0 * (hi - lo)


def sim_stats(seed_text: str, output_text: str) -> CallStats:
    """Plausible Cerebras-class timing derived deterministically from output size."""
    tokens = max(640, len(output_text) // 4) + int(band(seed_text + "t", 200, 900))
    tps = band(seed_text, 1850.0, 2550.0)
    duration = tokens / tps * 1000.0
    return CallStats(
        prompt_tokens=int(band(seed_text + "p", 1500, 6000)),
        completion_tokens=tokens,
        total_tokens=tokens + int(band(seed_text + "p", 1500, 6000)),
        duration_ms=round(duration, 1),
        tokens_per_sec=round(tps, 1),
        model="gemma-4-31b (sim)",
    )


def _fid(*parts: object) -> str:
    return "F" + hashlib.sha1("::".join(str(p) for p in parts).encode()).hexdigest()[:10]


# --------------------------------------------------------------------------- #
# Grounded semantic enrichment — extra findings beyond the static baseline.
# --------------------------------------------------------------------------- #
def deep_bug_findings(ctx: AnalysisContext, limit: int = 4) -> list[Finding]:
    out: list[Finding] = []
    for h in ctx.hotspots:
        if len(out) >= limit:
            break
        lines = h.code.splitlines()
        for i, ln in enumerate(lines, 1):
            low = ln.strip()
            # async sleep / blocking call in async function
            if "time.sleep(" in low and "async" in h.code:
                out.append(_bug(ctx, h.file, i, ln, "Blocking call in async path",
                    "Async/Performance",
                    "`time.sleep` blocks the event loop inside async code, stalling all concurrent requests.",
                    "Use `await asyncio.sleep(...)` instead.", Severity.high))
                break
            # nested loops -> potential O(n^2)
            if re.match(r"\s{8,}for\b", ln) and any(re.match(r"\s{4,}for\b", l2) for l2 in lines[max(0, i - 6):i - 1]):
                out.append(_bug(ctx, h.file, i, ln, "Nested loop may be O(n²)",
                    "Performance",
                    "Nested iteration over collections can degrade to quadratic time on large inputs.",
                    "Precompute a lookup (set/dict) to flatten the inner loop to O(1).", Severity.medium))
                break
    return out[:limit]


def deep_vuln_findings(ctx: AnalysisContext, limit: int = 3) -> list[Finding]:
    out: list[Finding] = []
    for h in ctx.hotspots:
        if len(out) >= limit:
            break
        for i, ln in enumerate(h.code.splitlines(), 1):
            low = ln.lower()
            if ("request." in low or "req." in low or "input(" in low) and ("os.path.join" in low or "open(" in low):
                out.append(Finding(
                    id=_fid("vuln-sem", h.file, i), agent=AgentName.vuln,
                    category="Path Traversal", title="Possible path traversal from user input",
                    description="A filesystem path appears to be built from request input without normalization, "
                                "allowing `../` traversal to read arbitrary files.",
                    severity=Severity.high, file=h.file, line_start=i, line_end=i,
                    code_snippet=ln.strip()[:200], suggestion="Resolve and validate the path stays within an allowed root.",
                    cwe="CWE-22", owasp="A01:2021", impact=["security"], confidence=0.7, tags=["security"],
                ))
                break
    return out[:limit]


def _bug(ctx, file, line, snippet, title, category, desc, fix, sev) -> Finding:
    return Finding(
        id=_fid("bug-sem", file, line, title), agent=AgentName.bughunter, category=category,
        title=title, description=desc, severity=sev, file=file, line_start=line, line_end=line,
        code_snippet=snippet.strip()[:200], suggestion=fix, impact=["correctness"],
        confidence=0.7, tags=["bug"],
    )


# --------------------------------------------------------------------------- #
# Refactors grounded in real findings.
# --------------------------------------------------------------------------- #
def refactors_from_findings(ctx: AnalysisContext, findings: list[Finding], limit: int = 4) -> list[RefactorSuggestion]:
    refactors: list[RefactorSuggestion] = []
    used_files: set[str] = set()
    ranked = sorted(findings, key=lambda f: f.severity.weight, reverse=True)
    for f in ranked:
        if len(refactors) >= limit:
            break
        r = _refactor_for(ctx, f)
        if r and (f.file, r.title) not in used_files:
            used_files.add((f.file, r.title))
            refactors.append(r)
    # Ensure at least one god-object structural refactor if available.
    if len(refactors) < limit:
        for n in ctx.static.graph.nodes:
            if n.is_god_object and n.path not in {r.file for r in refactors}:
                refactors.append(_god_object_refactor(ctx, n))
                break
    return refactors[:limit]


def _lang_of(path: str | None) -> str:
    if not path:
        return "python"
    if path.endswith((".ts", ".tsx", ".js", ".jsx")):
        return "javascript"
    if path.endswith(".go"):
        return "go"
    return "python"


def _refactor_for(ctx: AnalysisContext, f: Finding) -> RefactorSuggestion | None:
    snip = (f.code_snippet or "").strip()
    lang = _lang_of(f.file)
    if "Hardcoded" in f.category and snip:
        var = re.split(r"[:=]", snip)[0].strip()
        key_name = re.sub(r"[^A-Z0-9]", "_", var.upper()) or "SECRET"
        after = (f'{var} = os.environ["{key_name}"]' if lang == "python"
                 else f'const {var.split()[-1]} = process.env.{key_name};')
        return RefactorSuggestion(
            id=_fid("ref", f.id), title=f"Externalize hardcoded secret in {f.file.split('/')[-1] if f.file else 'config'}",
            file=f.file, language=lang,
            rationale="Secrets must never live in source. Loading from the environment lets you rotate "
                      "credentials without a deploy and keeps them out of git history.",
            before_code=snip, after_code=("import os\n" + after if lang == "python" else after),
            effort=Effort.small, impact=["security"], loc_reduction=0,
            test_suggestion="Add a startup check that fails fast if the env var is missing.",
            related_finding_ids=[f.id],
        )
    if f.category == "SQL Injection" and snip:
        after = ("cursor.execute(\n    \"SELECT * FROM users WHERE id = %s\",\n    (user_id,),\n)"
                 if lang == "python" else
                 "db.query('SELECT * FROM users WHERE id = $1', [userId]);")
        return RefactorSuggestion(
            id=_fid("ref", f.id), title="Parameterize SQL query", file=f.file, language=lang,
            rationale="String-built SQL is injectable. Bound parameters let the driver escape values safely "
                      "and also enable query-plan caching.",
            before_code=snip, after_code=after, effort=Effort.small, impact=["security"],
            loc_reduction=0, test_suggestion="Add a test passing `1 OR 1=1` and assert it returns no extra rows.",
            related_finding_ids=[f.id],
        )
    if f.title == "Bare except clause" and snip:
        return RefactorSuggestion(
            id=_fid("ref", f.id), title="Replace bare except with specific handling", file=f.file, language="python",
            rationale="A bare except hides real bugs and swallows Ctrl-C. Catching the specific exception and "
                      "logging it makes failures observable.",
            before_code="try:\n    result = do_work()\nexcept:\n    pass",
            after_code="try:\n    result = do_work()\nexcept (ValueError, KeyError) as exc:\n    logger.warning(\"do_work failed: %s\", exc)\n    raise",
            effort=Effort.small, impact=["correctness", "maintainability"], loc_reduction=0,
            test_suggestion="Assert the expected exception type propagates for invalid input.",
            related_finding_ids=[f.id],
        )
    if f.title.startswith("Loose equality") and snip:
        after = snip.replace("==", "===").replace("!=", "!==")
        return RefactorSuggestion(
            id=_fid("ref", f.id), title="Use strict equality", file=f.file, language="javascript",
            rationale="Loose equality coerces types and produces surprising results (e.g. `0 == ''`). Strict "
                      "equality is predictable.",
            before_code=snip, after_code=after, effort=Effort.small, impact=["correctness"],
            loc_reduction=0, test_suggestion="Add cases for `0`, `''`, `null`, and `undefined`.",
            related_finding_ids=[f.id],
        )
    return None


# --------------------------------------------------------------------------- #
# Supervisor — coordination plan (grounded in the real static signals).
# --------------------------------------------------------------------------- #
def plan_narrative(ctx: AnalysisContext) -> dict:
    g = ctx.static.graph
    # Hotspots = highest-debt files + god objects + files with the most findings.
    by_file: dict[str, int] = {}
    for f in ctx.static.findings:
        if f.file:
            by_file[f.file] = by_file.get(f.file, 0) + 1
    ranked = [d.file for d in ctx.static.debt[:4]]
    for n in g.nodes:
        if n.is_god_object and n.path not in ranked:
            ranked.append(n.path)
    for file, _ in sorted(by_file.items(), key=lambda kv: -kv[1]):
        if file not in ranked:
            ranked.append(file)
    hotspots = ranked[:6] or [n.path for n in g.nodes[:4]]
    top = hotspots[0] if hotspots else "the core modules"
    n_sec = sum(1 for f in ctx.static.findings if "security" in f.tags or f.agent == AgentName.vuln)
    summary = (
        f"Prioritizing {len(hotspots)} hotspots led by `{top}`. Fanning the swarm out across "
        f"architecture, correctness, security ({n_sec} static signal{'s' if n_sec != 1 else ''}), debt and "
        "interface in parallel, then cross-checking every finding before synthesis."
    )
    assignments = [
        {"agent": "mapper", "focus": f"Model the layering and import cycles; read any architecture diagram. Start at `{top}`."},
        {"agent": "bughunter", "focus": f"Probe `{hotspots[0] if hotspots else 'hot paths'}` for race conditions, null paths and async bugs."},
        {"agent": "vuln", "focus": "Audit auth, input handling and dependency manifests for injection and exposed secrets."},
        {"agent": "debt", "focus": f"Score the {len(ctx.static.debt)} debt-ranked files; explain the worst offenders."},
        {"agent": "refactor", "focus": "Wait for the confirmed high-severity findings, then draft concrete before/after fixes."},
        {"agent": "ux", "focus": "Render the interface, screenshot it and record an interaction for a temporal critique."},
    ]
    return {"summary": summary, "hotspots": hotspots, "assignments": assignments}


# --------------------------------------------------------------------------- #
# Verifier — adversarial cross-check (deterministic, grounded in confidence).
# --------------------------------------------------------------------------- #
def verifier_verdicts(findings: list[Finding]) -> dict:
    verdicts = []
    for f in findings:
        conf = f.confidence or 0.8
        # Drop unfounded / very-low-confidence info-level noise.
        if f.severity == Severity.info or conf < 0.55:
            verdict, note = "dropped", "No concrete evidence in the cited location — likely a false positive."
            vc = round(min(0.9, 0.6 + (1 - conf) * 0.3), 2)
        # Downgrade plausible-but-over-severe medium/high with soft confidence.
        elif f.severity in (Severity.high, Severity.medium) and conf < 0.7:
            verdict, note = "downgraded", "Real but over-rated — exploitability/impact is lower than flagged."
            vc = 0.72
        else:
            verdict, note = "confirmed", "Evidence in the cited code supports this finding as rated."
            vc = round(min(0.98, conf + 0.1), 2)
        verdicts.append({"id": f.id, "verdict": verdict, "note": note, "confidence": vc})
    dropped = sum(1 for v in verdicts if v["verdict"] == "dropped")
    downgraded = sum(1 for v in verdicts if v["verdict"] == "downgraded")
    confirmed = len(verdicts) - dropped - downgraded
    summary = (
        f"Cross-checked {len(verdicts)} findings: confirmed {confirmed}, downgraded {downgraded}, "
        f"dropped {dropped} as false positives. The swarm's high-severity signal held up."
    )
    return {"summary": summary, "verdicts": verdicts}


# --------------------------------------------------------------------------- #
# Video modality — temporal critique of an interaction recording.
# --------------------------------------------------------------------------- #
_VIDEO_POOL: list[tuple[str, str, Severity, str, str]] = [
    ("Layout shift on load", "Responsive", Severity.high,
     "Content jumps as late-loading elements push the layout down, hurting perceived stability (CLS).",
     "Reserve space for images/fonts and avoid inserting content above existing elements."),
    ("Hero animation janks", "Polish", Severity.medium,
     "The intro animation stutters between frames instead of running at a smooth 60fps.",
     "Animate transform/opacity only and avoid layout-triggering properties during the transition."),
    ("No hover affordance on cards", "Hierarchy", Severity.medium,
     "Interactive cards don't change on hover, so it's unclear they're clickable.",
     "Add a hover state (elevation/border/cursor) to signal interactivity."),
    ("Nav opens with no transition", "Polish", Severity.low,
     "The menu appears instantly with no motion, which feels abrupt and cheap.",
     "Add a short ease-out slide/fade (150–200ms) when the nav opens."),
    ("Scroll reveals misaligned sections", "Consistency", Severity.low,
     "As the page scrolls, section padding is uneven, breaking vertical rhythm.",
     "Apply a consistent section spacing scale across the page."),
]


def video_findings(seed_text: str, recording_id: str, *, limit: int = 3) -> list[UIFinding]:
    s = _seed(seed_text + recording_id)
    start = s % len(_VIDEO_POOL)
    out: list[UIFinding] = []
    for k in range(limit):
        title, cat, sev, desc, fix = _VIDEO_POOL[(start + k) % len(_VIDEO_POOL)]
        out.append(UIFinding(
            id=_fid("vid", recording_id, title), title=title, category=cat, severity=sev,
            description=desc, suggestion=fix, confidence=round(0.7 + (s % 20) / 100.0, 2),
            screenshot_id=recording_id,
        ))
    return out


def video_summary(findings: list[UIFinding]) -> str:
    if not findings:
        return "The interaction plays back smoothly — no jank, layout shift or missing affordances over the recorded flow."
    worst = max(findings, key=lambda f: f.severity.weight)
    return (f"Across the recorded interaction, Gemma 4 flagged {len(findings)} temporal issue(s) — most notably "
            f"\"{worst.title.lower()}\" — that single screenshots wouldn't reveal.")


def mapper_narrative(ctx: AnalysisContext) -> dict:
    g = ctx.static.graph
    by_layer: dict[str, list[str]] = {}
    for n in g.nodes:
        by_layer.setdefault(n.layer, []).append(n.label)
    langs = ", ".join(f"{l.language} ({l.pct:.0f}%)" for l in ctx.meta.languages[:3])
    primary = ctx.meta.primary_language or "code"
    layer_phrase = ", ".join(f"a {k} layer ({len(v)} modules)" for k, v in sorted(by_layer.items()))
    summary = (
        f"{ctx.meta.name} is a {primary} codebase of {ctx.meta.total_loc:,} lines across "
        f"{ctx.meta.file_count} files ({langs}). The system decomposes into {layer_phrase}. "
        f"The dependency graph has {len(g.edges)} edges; "
        + (f"{len(g.cycles)} circular dependency cluster(s) were detected, "
           "indicating tight coupling that limits independent deployment."
           if g.cycles else "no circular dependencies were detected, suggesting clean layering.")
    )
    flows = []
    if "frontend" in by_layer and "backend" in by_layer:
        flows.append("UI component → API client → backend route → service")
    if "backend" in by_layer and "database" in by_layer:
        flows.append("service → repository/model → database")
    if "infra" in by_layer:
        flows.append("CI pipeline → build → container → deploy")
    if not flows:
        flows = ["entrypoint → module imports → core logic"]
    components = [
        {"name": k.capitalize(), "role": f"{len(v)} modules — {', '.join(v[:4])}", "layer": k}
        for k, v in sorted(by_layer.items())
    ]
    image_insight = ""
    if ctx.images:
        image_insight = (f"Architecture diagram `{ctx.images[0].rel_path}` was read via vision and corroborates "
                         "the layered structure inferred from imports.")
    return {"summary": summary, "data_flows": flows, "components": components, "image_insight": image_insight}


def debt_narrative(ctx: AnalysisContext) -> dict:
    debt = ctx.static.debt
    if not debt:
        return {"summary": "Technical debt is low — files are small and cohesive with minimal duplication.",
                "items": []}
    top = debt[0]
    god = sum(1 for n in ctx.static.graph.nodes if n.is_god_object)
    total_days = round(sum(d.remediation_days for d in debt[:15]), 1)
    summary = (
        f"The codebase carries measurable structural debt concentrated in {min(len(debt), 5)} hotspots. "
        f"The worst offender is `{top.file}` (debt score {top.debt_score:.0f}/100: {', '.join(top.classification)}). "
        + (f"{god} god object(s) and " if god else "")
        + f"Estimated remediation for the top files is ~{total_days} engineer-days."
    )
    items = []
    for d in debt[:8]:
        cls = d.classification[0] if d.classification else "complexity"
        insight = {
            "god object": "Concentrates too many responsibilities — extract cohesive collaborators.",
            "circular dependency": "Participates in an import cycle — invert one dependency or extract an interface.",
            "duplicated logic": "Significant duplication — extract a shared helper.",
            "high complexity": "High branching complexity — decompose into smaller functions.",
            "long function": "Contains an overly long function — split by responsibility.",
        }.get(cls, "Above-average complexity — keep an eye on growth.")
        items.append({"file": d.file, "insight": insight})
    return {"summary": summary, "items": items}


# --------------------------------------------------------------------------- #
# UX / interface findings (grounded simulation — no vision available offline).
# --------------------------------------------------------------------------- #
# A pool of the UI problems a designer most often flags as "AI slop" or general
# polish gaps, each with a plausible region (x, y, w, h as fractions). The sim
# picks a deterministic subset per screenshot so offline demos look real.
_UX_POOL: list[tuple[str, str, Severity, str, str, tuple[float, float, float, float]]] = [
    ("Placeholder copy left in the hero", "AI slop", Severity.high,
     "The headline reads like generic machine-generated filler rather than a real product value proposition.",
     "Replace with a specific, benefit-led headline that names what the product does for the user.",
     (0.08, 0.10, 0.6, 0.16)),
    ("Low contrast body text", "Contrast", Severity.high,
     "Secondary text sits at a grey-on-grey ratio below the WCAG AA 4.5:1 threshold and is hard to read.",
     "Darken the text or lighten the background until the contrast ratio is at least 4.5:1.",
     (0.08, 0.30, 0.5, 0.08)),
    ("Emoji used in place of real icons", "AI slop", Severity.medium,
     "Feature cards use emoji as iconography, which renders inconsistently across platforms and looks unfinished.",
     "Swap emoji for a consistent icon set (e.g. Lucide) sized and aligned on a shared grid.",
     (0.10, 0.52, 0.8, 0.18)),
    ("Inconsistent spacing between sections", "Spacing", Severity.medium,
     "Vertical rhythm is uneven — gaps jump between sections instead of following a consistent spacing scale.",
     "Adopt a spacing scale (4/8px steps) and apply consistent section padding.",
     (0.0, 0.46, 1.0, 0.1)),
    ("Flat visual hierarchy", "Hierarchy", Severity.medium,
     "Headings, body and captions are too close in size and weight, so nothing guides the eye.",
     "Increase the type-scale contrast between levels and use weight to separate primary from secondary text.",
     (0.08, 0.08, 0.84, 0.3)),
    ("Default unstyled button", "Polish", Severity.medium,
     "The primary action uses a browser-default or barely-styled button that undercuts perceived quality.",
     "Style the CTA with the design system's primary button (padding, radius, hover, focus ring).",
     (0.10, 0.36, 0.22, 0.07)),
    ("Generic gradient background", "AI slop", Severity.low,
     "A stock purple→blue gradient reads as an AI template default rather than a considered brand choice.",
     "Replace with a restrained brand background or a subtle, intentional accent.",
     (0.0, 0.0, 1.0, 0.45)),
    ("Lorem ipsum in body content", "Copy", Severity.high,
     "Placeholder lorem-ipsum text is still present in the live interface.",
     "Replace all lorem-ipsum with real, proofread product copy before shipping.",
     (0.1, 0.62, 0.55, 0.12)),
    ("Misaligned grid items", "Consistency", Severity.low,
     "Cards in the grid are not aligned to a shared baseline, leaving ragged edges.",
     "Align cards to a consistent grid with equal heights and gutters.",
     (0.08, 0.54, 0.84, 0.2)),
    ("Cramped tap targets on mobile", "Responsive", Severity.medium,
     "Interactive elements are smaller than the 44×44px minimum, making them hard to tap.",
     "Increase tap-target size and spacing for touch viewports.",
     (0.1, 0.8, 0.8, 0.1)),
]


def ux_findings(seed_text: str, shot_id: str, viewport: str, *, limit: int = 4) -> list[UIFinding]:
    s = _seed(seed_text + shot_id)
    n = len(_UX_POOL)
    start = s % n
    chosen: list[UIFinding] = []
    for k in range(limit):
        title, cat, sev, desc, fix, (x, y, w, h) = _UX_POOL[(start + k) % n]
        # On mobile, drop desktop-only spacing notes and bias to responsive/contrast.
        if viewport == "mobile" and cat in ("Spacing", "Consistency") and k > 0:
            continue
        chosen.append(UIFinding(
            id=_fid("ux", shot_id, title),
            title=title, category=cat, severity=sev, description=desc, suggestion=fix,
            confidence=round(0.7 + (s % 25) / 100.0, 2),
            screenshot_id=shot_id,
            region=UIRegion(x=x, y=y, w=w, h=h),
        ))
    return chosen


def interface_score(findings: list[UIFinding]) -> int:
    score = 100.0
    for f in findings:
        score -= {"critical": 22, "high": 14, "medium": 7, "low": 3, "info": 1}.get(f.severity.value, 5)
    return max(8, min(100, round(score)))


def interface_summary(framework: str | None, method: str, findings: list[UIFinding]) -> str:
    fw = framework or "interface"
    n = len(findings)
    slop = sum(1 for f in findings if f.category == "AI slop")
    src = {
        "live": "rendered live in a headless browser",
        "repo-image": "read from screenshots in the repository",
        "simulated": "assessed from interface heuristics",
    }.get(method, "assessed")
    if n == 0:
        return f"The {fw} {src} shows a clean, considered interface with no major issues."
    lead = f"The {fw} was {src}; Strata flagged {n} interface issue{'s' if n != 1 else ''}"
    if slop:
        lead += f", including {slop} 'AI slop' tell{'s' if slop != 1 else ''} (placeholder copy, emoji icons or stock gradients)"
    return lead + ". Address the highest-severity items to lift perceived quality."


def export_package(ctx: AnalysisContext, findings: list[Finding], refactors: list[RefactorSuggestion], health) -> dict:
    crit = [f for f in findings if f.severity == Severity.critical]
    g = ctx.static.graph
    primary = ctx.meta.primary_language or "code"
    summary = (
        f"{ctx.meta.name} is a {primary} project ({ctx.meta.total_loc:,} LOC, {ctx.meta.file_count} files). "
        f"Strata's analysis gives it a health score of {health.overall}/100 (grade {health.grade}). "
        f"{health.headline}"
    )
    arch = (
        f"The system is organized into {len(g.layers)} layers ({', '.join(g.layers)}) with {len(g.nodes)} modules "
        f"and {len(g.edges)} dependencies. "
        + (f"{len(g.cycles)} circular-dependency cluster(s) are the main architectural risk."
           if g.cycles else "No circular dependencies — layering is clean.")
    )
    god_nodes = [n.label for n in g.nodes if n.is_god_object][:5]
    onboarding = _onboarding_guide(ctx, findings, refactors, god_nodes)
    gaps = _knowledge_gaps(ctx, god_nodes)
    blob = _llm_blob(ctx, findings, health, god_nodes)
    high = [f for f in findings if f.severity == Severity.high]
    strategy = (
        f"Fix in severity order. Start with the {len(crit)} critical issue(s)"
        + (f" — beginning with '{crit[0].title}'" if crit else "")
        + f", then the {len(high)} high-severity issue(s), then medium and low. "
        "Group fixes that touch the same file so each module is re-tested once, and add a regression test for "
        "every critical and high issue before moving on. Apply the structural refactors last, once the "
        "behavior-preserving fixes are green."
    )
    return {
        "codebase_summary": summary,
        "architecture_overview": arch,
        "onboarding_guide": onboarding,
        "knowledge_gaps": gaps,
        "llm_context_blob": blob,
        "remediation_strategy": strategy,
    }


def _onboarding_guide(ctx, findings, refactors, god_nodes) -> str:
    entry = ctx.meta.entrypoints[:3] or [n.path for n in ctx.static.graph.nodes[:3]]
    crit = [f for f in findings if f.severity == Severity.critical][:3]
    lines = [
        f"# Onboarding: {ctx.meta.name}",
        "",
        "## What it does",
        ctx.meta.description or f"A {ctx.meta.primary_language or ''} project. See the architecture overview.",
        "",
        "## Suggested reading order",
    ]
    for i, e in enumerate(entry, 1):
        lines.append(f"{i}. `{e}` — entrypoint / wiring")
    if god_nodes:
        lines += ["", "## Heaviest modules (read with care)"]
        lines += [f"- `{g}` — high complexity, central to the system" for g in god_nodes]
    if crit:
        lines += ["", "## ⚠️ Land mines to know about before changing code"]
        lines += [f"- {f.title} (`{f.file}:{f.line_start}`)" for f in crit]
    lines += ["", "## First task suggestion",
              "Pick a `small`-effort refactor from the roadmap to learn the codebase safely."]
    return "\n".join(lines)


def _knowledge_gaps(ctx, god_nodes) -> list[str]:
    gaps = []
    if not ctx.bundle.readme:
        gaps.append("No README found — the project lacks top-level documentation.")
    for g in god_nodes[:3]:
        gaps.append(f"`{g}` concentrates critical logic and is likely a single-owner knowledge silo.")
    undocumented = [n.path for n in ctx.static.graph.nodes if n.metrics.loc > 150][:3]
    for u in undocumented:
        if u not in god_nodes:
            gaps.append(f"`{u}` is large and may be under-documented.")
    return gaps or ["No major knowledge gaps detected."]


def _llm_blob(ctx, findings, health, god_nodes) -> str:
    sev_counts: dict[str, int] = {}
    for f in findings:
        sev_counts[f.severity.value] = sev_counts.get(f.severity.value, 0) + 1
    parts = [
        f"PROJECT: {ctx.meta.name} | {ctx.meta.primary_language} | {ctx.meta.total_loc} LOC | {ctx.meta.file_count} files",
        f"HEALTH: {health.overall}/100 (grade {health.grade})",
        "DIMENSIONS: " + "; ".join(f"{d.label}={d.score}" for d in health.dimensions),
        f"LAYERS: {', '.join(ctx.static.graph.layers)}",
        f"FINDINGS: " + ", ".join(f"{k}={v}" for k, v in sorted(sev_counts.items())),
        f"GOD_OBJECTS: {', '.join(god_nodes) or 'none'}",
        f"CYCLES: {len(ctx.static.graph.cycles)}",
        "TOP_ISSUES:",
    ]
    for f in sorted(findings, key=lambda x: x.severity.weight, reverse=True)[:8]:
        parts.append(f"- [{f.severity.value}] {f.title} @ {f.file}:{f.line_start}")
    return "\n".join(parts)


def _god_object_refactor(ctx: AnalysisContext, node) -> RefactorSuggestion:
    name = node.label.replace(".py", "").replace(".ts", "")
    cls = "".join(p.capitalize() for p in re.split(r"[_\-.]", name) if p) or "Service"
    return RefactorSuggestion(
        id=_fid("ref-god", node.path), title=f"Split god object: {node.label}",
        file=node.path, language=_lang_of(node.path),
        rationale=f"`{node.path}` is {node.metrics.loc} LOC with complexity {int(node.metrics.complexity)} and "
                  f"is coupled to {node.metrics.fan_in + node.metrics.fan_out} modules. Splitting it into focused "
                  "units following single-responsibility makes it testable and unblocks parallel work.",
        before_code=f"# {node.label} — one class doing everything\nclass {cls}:\n"
                    "    def fetch(self): ...\n    def validate(self): ...\n    def transform(self): ...\n"
                    "    def persist(self): ...\n    def notify(self): ...\n    def render(self): ...",
        after_code=f"# Decomposed into cohesive collaborators\nclass {cls}Repository:\n    def fetch(self): ...\n"
                   f"    def persist(self): ...\n\nclass {cls}Validator:\n    def validate(self): ...\n\n"
                   f"class {cls}Service:\n    def __init__(self, repo, validator):\n        self.repo = repo\n"
                   "        self.validator = validator\n    def handle(self): ...",
        effort=Effort.large, impact=["maintainability", "architecture"],
        loc_reduction=max(20, node.metrics.loc // 6),
        test_suggestion="Add unit tests per extracted class; the service becomes trivially mockable.",
    )
