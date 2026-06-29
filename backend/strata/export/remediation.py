"""Assemble the comprehensive AI-coding-agent remediation report.

This is the Export deliverable: ONE long, self-contained Markdown brief the user
can hand to any AI coding tool (Cursor, Claude Code, Copilot, Windsurf, …) so it
can fix *every* issue Strata found with zero ambiguity. It is built
deterministically from the verified finding set — so no issue is ever dropped —
while the LLM only contributes the orienting narrative (summary, architecture,
fix strategy). Every issue becomes a numbered, fully-specified task: exact
location, the offending code, why it's wrong, explicit step-by-step fix
instructions, how to verify, and a definition of done.
"""
from __future__ import annotations

from ..models import Severity

_SEV_LABEL = {
    Severity.critical: "CRITICAL",
    Severity.high: "HIGH",
    Severity.medium: "MEDIUM",
    Severity.low: "LOW",
    Severity.info: "INFO",
}
_SEV_EMOJI = {
    Severity.critical: "🔴",
    Severity.high: "🟠",
    Severity.medium: "🟡",
    Severity.low: "🔵",
    Severity.info: "⚪",
}


def _sev_weight(sev) -> int:
    try:
        return sev.weight
    except Exception:  # noqa: BLE001
        return 0


def _loc(f) -> str:
    if not f.file:
        return "_location not pinpointed — search the codebase for the pattern described below_"
    span = f"`{f.file}`"
    if f.line_start:
        span += f", line {f.line_start}" + (f"–{f.line_end}" if f.line_end and f.line_end != f.line_start else "")
    return span


def _lang_hint(file: str | None) -> str:
    if not file:
        return ""
    ext = file.rsplit(".", 1)[-1].lower() if "." in file else ""
    return {
        "py": "python", "js": "javascript", "jsx": "jsx", "ts": "typescript", "tsx": "tsx",
        "go": "go", "rb": "ruby", "java": "java", "php": "php", "rs": "rust", "c": "c",
        "cpp": "cpp", "cs": "csharp", "sql": "sql", "sh": "bash", "yml": "yaml", "yaml": "yaml",
    }.get(ext, "")


def _classification(f) -> str:
    bits = [b for b in (f.cwe, f.owasp, f.cve) if b]
    return " · ".join(bits)


def _finding_task(idx: int, f) -> list[str]:
    out: list[str] = []
    sev = f.severity
    out.append(f"### TASK {idx} · {_SEV_EMOJI.get(sev, '•')} {f.title}")
    out.append("")
    meta = [f"**Severity:** {_SEV_LABEL.get(sev, str(sev))}", f"**Category:** {f.category}"]
    if f.confidence:
        meta.append(f"**Confidence:** {round(f.confidence * 100)}%")
    if f.verdict:
        meta.append(f"**Verifier:** {f.verdict}")
    out.append("  |  ".join(meta) + "  ")
    out.append(f"**Location:** {_loc(f)}  ")
    cls = _classification(f)
    if cls:
        out.append(f"**Classification:** {cls}  ")
    out.append(f"**Detected by:** {f.agent.value if hasattr(f.agent, 'value') else f.agent}  ")
    out.append("")

    out.append("**What is wrong**")
    out.append("")
    out.append(f.description or f.title)
    out.append("")
    if f.verify_note:
        out.append(f"> Verifier note: {f.verify_note}")
        out.append("")

    if f.code_snippet:
        out.append("**Offending code (fix exactly this region)**")
        out.append("")
        out.append(f"```{_lang_hint(f.file)}")
        out.append(f.code_snippet.rstrip())
        out.append("```")
        out.append("")

    out.append("**How to fix — follow these steps precisely**")
    out.append("")
    steps: list[str] = []
    if f.file:
        anchor = f"`{f.file}`" + (f" at line {f.line_start}" if f.line_start else "")
        steps.append(f"Open {anchor} and locate the code shown above.")
    fix = (f.suggestion or "").strip()
    if fix:
        steps.append(f"Apply this fix: {fix}")
    else:
        steps.append("Rewrite the affected code to eliminate the problem described above while preserving its intended behavior.")
    if f.cwe or f.owasp:
        steps.append(f"Confirm the change closes the underlying weakness ({_classification(f) or 'see classification'}) — not just the symptom.")
    steps.append("Check every other call site / usage of the changed code in the repository and update them to match.")
    for i, s in enumerate(steps, 1):
        out.append(f"{i}. {s}")
    out.append("")

    out.append("**Verify the fix**")
    out.append("")
    out.append("- Re-read the changed region and confirm the issue above is fully resolved.")
    out.append("- Run the project's test suite and linter; nothing that previously passed may now fail.")
    out.append("- Add a regression test that fails on the original code and passes on your fix.")
    out.append("")

    out.append("**Definition of done**")
    out.append("")
    out.append(f"- [ ] The {_SEV_LABEL.get(sev, 'issue').lower()} issue at {_loc(f)} is fixed as specified.")
    out.append("- [ ] Existing behavior is preserved; all tests and the build pass.")
    out.append("- [ ] A regression test covering this case has been added.")
    out.append("")
    out.append("---")
    out.append("")
    return out


def _refactor_task(idx: int, r) -> list[str]:
    out: list[str] = []
    out.append(f"### REFACTOR {idx} · {r.title}")
    out.append("")
    meta = [f"**Effort:** {r.effort.value if hasattr(r.effort, 'value') else r.effort}"]
    if r.impact:
        meta.append(f"**Impact:** {', '.join(r.impact)}")
    if r.loc_reduction:
        meta.append(f"**LOC reduction:** ~{r.loc_reduction}")
    out.append("  |  ".join(meta) + "  ")
    if r.file:
        out.append(f"**File:** `{r.file}`  ")
    out.append("")
    out.append("**Why**")
    out.append("")
    out.append(r.rationale or "")
    out.append("")
    if r.before_code:
        out.append("**Before**")
        out.append("")
        out.append(f"```{r.language or _lang_hint(r.file)}")
        out.append(r.before_code.rstrip())
        out.append("```")
        out.append("")
    if r.after_code:
        out.append("**After — apply this**")
        out.append("")
        out.append(f"```{r.language or _lang_hint(r.file)}")
        out.append(r.after_code.rstrip())
        out.append("```")
        out.append("")
    if r.test_suggestion:
        out.append(f"**Test to add:** {r.test_suggestion}")
        out.append("")
    out.append("---")
    out.append("")
    return out


def build_remediation_report(
    *,
    meta,
    health,
    findings: list,
    refactors: list,
    dependencies: list,
    summary: str = "",
    architecture: str = "",
    strategy: str = "",
) -> str:
    """Return the full Markdown remediation brief for an AI coding agent."""
    ordered = sorted(findings, key=lambda f: (-_sev_weight(f.severity), f.file or "", f.line_start or 0))
    counts: dict[str, int] = {}
    for f in ordered:
        counts[_SEV_LABEL.get(f.severity, "OTHER")] = counts.get(_SEV_LABEL.get(f.severity, "OTHER"), 0) + 1
    count_str = ", ".join(f"{n} {lab.lower()}" for lab, n in counts.items()) or "0"
    name = getattr(meta, "name", "this codebase")
    primary = getattr(meta, "primary_language", None) or "code"

    L: list[str] = []
    a = L.append

    # --- Title + how-to-use preamble (addressed to the AI agent) ----------- #
    a(f"# Remediation Brief — {name}")
    a("")
    a(f"> Generated by **Strata**. {getattr(meta, 'total_loc', 0):,} LOC · "
      f"{getattr(meta, 'file_count', 0)} files · primary language {primary} · "
      f"health {getattr(health, 'overall', 0)}/100 (grade {getattr(health, 'grade', '—')}).")
    a("")
    a("## How to use this document")
    a("")
    a("You are an autonomous AI coding agent. This is a **complete, self-contained work order** to "
      f"remediate **every** issue found in `{name}`. It contains {len(ordered)} issue(s) ({count_str})"
      + (f" plus {len(refactors)} structural refactor(s)" if refactors else "")
      + (f" and {len(dependencies)} vulnerable dependency upgrade(s)" if dependencies else "")
      + ". Work through it end to end and do not stop until every task's *Definition of done* is satisfied.")
    a("")
    a("**Ground rules — follow exactly:**")
    a("")
    a("1. Fix **every** task below. Do not skip, summarize, or defer any of them.")
    a("2. Make the **smallest change** that fully resolves each issue. Preserve all existing, intended behavior.")
    a("3. Treat each `Offending code` block as the exact region to change; keep surrounding code and style intact.")
    a("4. After each fix, run the build, the test suite, and the linter. Never leave the repo in a broken state.")
    a("5. Add a regression test for every CRITICAL and HIGH issue you fix.")
    a("6. Work in severity order: all CRITICAL first, then HIGH, MEDIUM, LOW.")
    a("7. If a fix is ambiguous, prefer the safest interpretation and leave a `// FIXME(strata): <why>` note rather than guessing destructively.")
    a("8. When finished, tick every checkbox in the *Completion checklist* at the end.")
    a("")

    if summary:
        a("## Codebase context")
        a("")
        a(summary)
        a("")
    if architecture:
        a("### Architecture")
        a("")
        a(architecture)
        a("")
    if strategy:
        a("### Recommended fix strategy")
        a("")
        a(strategy)
        a("")

    # --- Issue index table -------------------------------------------------- #
    if ordered:
        a("## Issue index")
        a("")
        a("| # | Severity | Category | Location | Issue |")
        a("|---|----------|----------|----------|-------|")
        for i, f in enumerate(ordered, 1):
            loc = f.file or "—"
            if f.file and f.line_start:
                loc += f":{f.line_start}"
            title = f.title.replace("|", "\\|")
            a(f"| {i} | {_SEV_EMOJI.get(f.severity, '')} {_SEV_LABEL.get(f.severity, '')} | "
              f"{f.category} | `{loc}` | {title} |")
        a("")

    # --- One detailed task per finding ------------------------------------- #
    a("## Remediation tasks")
    a("")
    if not ordered:
        a("_No code-level bugs, vulnerabilities, or security issues were found._")
        a("")
    for i, f in enumerate(ordered, 1):
        L.extend(_finding_task(i, f))

    # --- Structural refactors ---------------------------------------------- #
    if refactors:
        a("## Structural refactors")
        a("")
        a("These are not bugs but concrete improvements that reduce risk and maintenance cost. "
          "Apply them after the issues above.")
        a("")
        for i, r in enumerate(refactors, 1):
            L.extend(_refactor_task(i, r))

    # --- Vulnerable dependencies ------------------------------------------- #
    if dependencies:
        a("## Vulnerable dependencies — upgrade these")
        a("")
        a("| Package | Current | Severity | Advisory | Fixed in |")
        a("|---------|---------|----------|----------|----------|")
        for d in dependencies:
            sev = d.severity.value if hasattr(d.severity, "value") else d.severity
            a(f"| `{d.name}` | {d.version or '—'} | {sev} | {d.cve or '—'} | {d.fixed_in or '—'} |")
        a("")
        a("For each: bump to the **Fixed in** version (or the latest secure release), reinstall the "
          "lockfile, and run the full test suite to catch breaking changes before committing.")
        a("")

    # --- Completion checklist ---------------------------------------------- #
    a("## Completion checklist")
    a("")
    a("Tick each item only when its *Definition of done* is met:")
    a("")
    for i, f in enumerate(ordered, 1):
        loc = f.file or "—"
        if f.file and f.line_start:
            loc += f":{f.line_start}"
        a(f"- [ ] TASK {i} — {_SEV_LABEL.get(f.severity, '')}: {f.title} (`{loc}`)")
    for i, r in enumerate(refactors, 1):
        a(f"- [ ] REFACTOR {i} — {r.title}")
    for d in dependencies:
        a(f"- [ ] DEP — upgrade `{d.name}` to {d.fixed_in or 'a secure version'}")
    a("- [ ] Full test suite passes")
    a("- [ ] Build + linter pass with no new warnings")
    a("")
    a(f"_End of remediation brief — {len(ordered)} issue(s), "
      f"{len(refactors)} refactor(s), {len(dependencies)} dependency upgrade(s)._")
    a("")
    return "\n".join(L)
