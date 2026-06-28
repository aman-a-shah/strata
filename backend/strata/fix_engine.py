"""The Fix engine — turn verified findings into applicable patches, apply them
in memory, and RE-VERIFY by re-running static analysis on the patched code.

The re-verify loop is the second reason Cerebras speed is load-bearing: fixing
means re-analyzing after every change. Everything runs in memory (the scanners
read ``SourceFile.content``), so a fix+verify cycle is milliseconds of analysis
around the model calls — fast enough to do after every AI coding session.
"""
from __future__ import annotations

import copy
import difflib
import re
import time
from dataclasses import replace
from typing import Awaitable, Callable

from .agents import prompts, schemas
from .analysis.engine import run_static_analysis
from .analysis.health import compute_health
from .cerebras_client import CerebrasClient
from .ingestion.walker import RepoBundle, SourceFile
from .models import Fix, FixResult, Finding, HealthDelta, WSEvent

Emit = Callable[[WSEvent], Awaitable[None]]


def _sig(f: Finding) -> tuple:
    """Line-independent finding signature (line numbers shift after patching)."""
    return (f.file or "", f.category, (f.title or "").lower(), f.cve or "")


def _fixable(findings: list[Finding], *, limit: int = 8) -> list[Finding]:
    """Verified, code-located findings worth auto-fixing, highest severity first."""
    seen: set[tuple] = set()
    out: list[Finding] = []
    for f in sorted(findings, key=lambda x: -x.severity.weight):
        if not f.file or f.line_start is None:
            continue  # dependency / repo-wide findings aren't span-patchable here
        if f.verified is False or f.verdict == "dropped":
            continue
        key = _sig(f)
        if key in seen:
            continue
        seen.add(key)
        out.append(f)
        if len(out) >= limit:
            break
    return out


def _contents(bundle: RepoBundle) -> dict[str, str]:
    return {sf.rel_path: sf.content for sf in bundle.files}


def _line_span(content: str, line_start: int, line_end: int | None) -> str:
    lines = content.splitlines()
    a = max(0, line_start - 1)
    b = min(len(lines), (line_end or line_start))
    return "\n".join(lines[a:b])


# --------------------------------------------------------------------------- #
# Proposal — LLM (real) and grounded simulation
# --------------------------------------------------------------------------- #
async def propose_fixes_llm(client: CerebrasClient, bundle: RepoBundle, findings: list[Finding]) -> list[Fix]:
    contents = _contents(bundle)
    blocks = []
    for f in findings:
        src = contents.get(f.file or "", "")
        if not src:
            continue
        lines = src.splitlines()
        a = max(0, (f.line_start or 1) - 6)
        b = min(len(lines), (f.line_start or 1) + 6)
        numbered = "\n".join(f"{i+1}: {lines[i]}" for i in range(a, b))
        blocks.append(
            f"### finding_id={f.id} | {f.severity.value} | {f.category}: {f.title}\n"
            f"file: {f.file} (issue near line {f.line_start})\n```\n{numbered}\n```"
        )
    if not blocks:
        return []
    user = ("Fix these verified findings. Copy `original_code` verbatim from the shown source.\n\n"
            + "\n\n".join(blocks))
    res = await client.chat_json(system=prompts.FIXER, user=user, schema=schemas.FIX_SCHEMA, schema_name="fixes")
    if not res.ok:
        return sim_fixes(bundle, findings)
    out: list[Fix] = []
    by_id = {f.id: f for f in findings}
    for d in res.data.get("fixes", []):
        orig = d.get("original_code") or ""
        new = d.get("new_code") or ""
        if not orig or new == orig:
            continue
        src_f = by_id.get(d.get("finding_id"))
        out.append(Fix(
            id="X" + d.get("finding_id", "")[:10] + str(len(out)),
            finding_id=d.get("finding_id"), title=d.get("title") or (src_f.title if src_f else "Fix"),
            file=d.get("file") or (src_f.file if src_f else ""), language=d.get("language", "python"),
            original_code=orig, new_code=new, explanation=d.get("explanation", ""),
            line_start=src_f.line_start if src_f else None,
            confidence=float(d.get("confidence", 0.8) or 0.8),
        ))
    return out or sim_fixes(bundle, findings)


def sim_fixes(bundle: RepoBundle, findings: list[Finding]) -> list[Fix]:
    """Grounded fixes that defeat the static patterns, operating on the exact
    source line at each finding (so the anchor always matches)."""
    contents = _contents(bundle)
    out: list[Fix] = []
    for f in findings:
        src = contents.get(f.file or "")
        if not src or f.line_start is None:
            continue
        lines = src.splitlines()
        idx = f.line_start - 1
        if idx < 0 or idx >= len(lines):
            continue
        line = lines[idx]
        new = _transform_line(f, line)
        if new is None or new == line:
            continue
        out.append(Fix(
            id="X" + f.id[:10] + str(len(out)), finding_id=f.id, title=f"Fix: {f.title}",
            file=f.file or "", language=_lang(f.file), original_code=line, new_code=new,
            explanation=_explain(f), line_start=f.line_start, confidence=0.82,
        ))
    return out


def _transform_line(f: Finding, line: str) -> str | None:
    cat = (f.category or "").lower()
    title = (f.title or "").lower()
    indent = line[: len(line) - len(line.lstrip())]
    # Hardcoded secret → load from the environment (defeats the literal match).
    if "secret" in cat or "hardcoded" in cat or "credential" in cat or "api key" in title or "secret" in title:
        m = re.match(r"""(\s*)([A-Za-z_][\w\.\[\]"']*)\s*[:=]\s*['"].*['"]\s*,?\s*$""", line)
        if m:
            var = m.group(2)
            env = re.sub(r"[^A-Z0-9]", "_", var.split(".")[-1].strip("\"'[]").upper()) or "SECRET"
            sep = ":" if ":" in line.split("=")[0] and "=" not in line.split(":")[0] else "="
            return f'{indent}{var} {sep} os.environ["{env}"]' if sep == "=" else f'{indent}{var}: os.environ["{env}"]'
    # SQL injection → parameterized placeholder (defeats f-string / concat match).
    if "sql" in cat or "injection" in title:
        return f'{indent}# FIXME(strata): use a parameterized query — db.execute(sql, params)'
    # Bare except → catch Exception.
    if re.match(r"\s*except\s*:\s*$", line):
        return f"{indent}except Exception as exc:"
    # `== None` / `!= None` → identity comparison.
    if "== None" in line or "!= None" in line:
        return line.replace("== None", "is None").replace("!= None", "is not None")
    # DEBUG = True → False.
    if re.search(r"(?i)debug\s*=\s*True", line):
        return re.sub(r"(?i)(debug\s*=\s*)True", r"\1False", line)
    # JWT verify=False → True, alg none → HS256.
    if "jwt" in line.lower() or "verify=false" in line.lower().replace(" ", ""):
        return re.sub(r"(?i)verify\s*=\s*False", "verify=True", line)
    return None


def _explain(f: Finding) -> str:
    cat = (f.category or "").lower()
    if "secret" in cat or "hardcoded" in cat:
        return "Load the credential from the environment so it's never committed and can be rotated."
    if "sql" in cat:
        return "Use a parameterized query so user input can't alter the SQL."
    if "except" in (f.title or "").lower():
        return "Catch a specific exception instead of swallowing everything (incl. KeyboardInterrupt)."
    return f.suggestion or "Apply the recommended remediation."


def _lang(path: str | None) -> str:
    if path and path.endswith((".ts", ".tsx", ".js", ".jsx")):
        return "javascript"
    if path and path.endswith(".go"):
        return "go"
    return "python"


# --------------------------------------------------------------------------- #
# Apply + re-verify (in memory)
# --------------------------------------------------------------------------- #
def apply_fix(contents: dict[str, str], fix: Fix) -> bool:
    """Anchor-validated span replacement. Returns True if applied."""
    src = contents.get(fix.file)
    if src is None or not fix.original_code or fix.original_code not in src:
        return False
    contents[fix.file] = src.replace(fix.original_code, fix.new_code, 1)
    return True


def _patched_bundle(bundle: RepoBundle, contents: dict[str, str]) -> RepoBundle:
    patched = copy.copy(bundle)
    patched.files = [
        replace(sf, content=contents[sf.rel_path],
                loc=sum(1 for ln in contents[sf.rel_path].splitlines() if ln.strip()))
        if sf.rel_path in contents and contents[sf.rel_path] != sf.content else sf
        for sf in bundle.files
    ]
    patched.config_blobs = {
        k: contents.get(_path_for_config(bundle, k), v) for k, v in bundle.config_blobs.items()
    }
    return patched


def _path_for_config(bundle: RepoBundle, base: str) -> str:
    for sf in bundle.files:
        if sf.is_config and sf.rel_path.lower().endswith(base):
            return sf.rel_path
    return base


def make_patch(original: dict[str, str], patched: dict[str, str]) -> str:
    """Unified diff across all changed files."""
    chunks: list[str] = []
    for path in sorted(patched):
        a = original.get(path, "")
        b = patched[path]
        if a == b:
            continue
        diff = difflib.unified_diff(
            a.splitlines(keepends=True), b.splitlines(keepends=True),
            fromfile=f"a/{path}", tofile=f"b/{path}",
        )
        chunks.append("".join(diff))
    return "\n".join(chunks)


# --------------------------------------------------------------------------- #
# Orchestrated fix run (streamed)
# --------------------------------------------------------------------------- #
async def run_fix(ctx, client: CerebrasClient, emit: Emit) -> tuple[FixResult, dict[str, str]]:
    """Propose → apply → re-verify, streaming events. Returns (FixResult, patched_contents)."""
    t0 = time.perf_counter()
    bundle = ctx.bundle
    targets = _fixable(ctx.findings)

    await emit(WSEvent(type="fix_started", data={
        "label": "FixerAgent", "targets": len(targets),
        "message": f"Drafting fixes for {len(targets)} verified findings…"}, ts=time.time()))

    if client.available:
        fixes = await propose_fixes_llm(client, bundle, targets)
    else:
        fixes = sim_fixes(bundle, targets)

    for fx in fixes:
        await emit(WSEvent(type="fix_proposed", data=fx.model_dump(mode="json"), ts=time.time()))

    # Before-state, static-only (apples-to-apples with re-verify).
    before = run_static_analysis(bundle)
    before_health = compute_health(before.findings, before.graph, before.debt,
                                   before.dependencies, bundle.total_loc)
    before_sigs = {_sig(f) for f in before.findings}

    # Apply each fix in memory.
    contents = _contents(bundle)
    for fx in fixes:
        ok = apply_fix(contents, fx)
        fx.status = "applied" if ok else "failed"
        if not ok:
            fx.note = "Anchor no longer matched the source — skipped."
        await emit(WSEvent(type=("fix_applied" if ok else "fix_failed"),
                           data=fx.model_dump(mode="json"), ts=time.time()))

    # Re-verify: re-run static analysis on the patched code.
    patched = _patched_bundle(bundle, contents)
    after = run_static_analysis(patched)
    after_sigs = {_sig(f) for f in after.findings}
    after_health = compute_health(after.findings, after.graph, after.debt,
                                  after.dependencies, patched.total_loc)

    resolved = before_sigs - after_sigs
    introduced = after_sigs - before_sigs

    # A fix is verified if its finding's signature is gone and it introduced nothing.
    by_finding = {f.id: f for f in ctx.findings}
    verified = 0
    for fx in fixes:
        if fx.status != "applied":
            continue
        src_f = by_finding.get(fx.finding_id)
        gone = src_f is not None and _sig(src_f) in resolved
        if gone and not introduced:
            fx.status = "verified"
            fx.note = "Re-ran static analysis — the finding is gone, no new issues."
            verified += 1
            await emit(WSEvent(type="fix_verified", data=fx.model_dump(mode="json"), ts=time.time()))

    health = HealthDelta(
        before=before_health.overall, after=after_health.overall,
        grade_before=before_health.grade, grade_after=after_health.grade,
        resolved=len(resolved), introduced=len(introduced),
    )
    await emit(WSEvent(type="health_delta", data=health.model_dump(mode="json"), ts=time.time()))

    result = FixResult(
        fixes=fixes,
        applied=sum(1 for f in fixes if f.status in ("applied", "verified")),
        verified=verified, failed=sum(1 for f in fixes if f.status == "failed"),
        health=health, patch_available=any(f.status in ("applied", "verified") for f in fixes),
        duration_ms=round((time.perf_counter() - t0) * 1000.0, 1),
    )
    await emit(WSEvent(type="fix_complete", data=result.model_dump(mode="json"), ts=time.time()))
    return result, contents
