"""The six specialist agents.

Each implements two execution paths that produce identical output shapes:
``_run_llm`` (real Gemma 4 on Cerebras, structured output) and ``_run_sim``
(grounded simulation). The orchestrator treats them uniformly.
"""
from __future__ import annotations

import asyncio
import hashlib
import time
from dataclasses import dataclass

from ..cerebras_client import CallStats, CerebrasClient
from ..models import (
    AgentName,
    AgentState,
    Effort,
    Finding,
    InterfaceReport,
    RefactorSuggestion,
    Severity,
    UIFinding,
    UIRecording,
    UIRegion,
    UIScreenshot,
    WSEvent,
)


def _now_ts() -> float:
    return time.time()
from . import prompts, schemas, simulate
from .base import AgentResult, BaseAgent, Emit
from .context import AnalysisContext


def _fid(*parts: object) -> str:
    return "F" + hashlib.sha1("::".join(str(p) for p in parts).encode()).hexdigest()[:10]


def _coerce_severity(v: str) -> Severity:
    try:
        return Severity(v.lower())
    except (ValueError, AttributeError):
        return Severity.medium


def _coerce_effort(v: str | None) -> Effort:
    try:
        return Effort((v or "medium").lower())
    except ValueError:
        return Effort.medium


def _finding_from_llm(agent: AgentName, d: dict, valid_files: set[str]) -> Finding | None:
    file = d.get("file") or None
    if file and file not in valid_files:
        # tolerate basename-only references
        match = next((p for p in valid_files if p.endswith(file)), None)
        file = match or file
    title = (d.get("title") or "").strip()
    if not title:
        return None
    return Finding(
        id=_fid(agent.value, file, d.get("line_start"), title),
        agent=agent, category=(d.get("category") or "Issue").strip(), title=title,
        description=(d.get("description") or "").strip(),
        severity=_coerce_severity(d.get("severity", "medium")),
        file=file, line_start=d.get("line_start"), line_end=d.get("line_start"),
        suggestion=(d.get("suggestion") or "").strip() or None,
        cwe=d.get("cwe") or None, owasp=d.get("owasp") or None,
        confidence=float(d.get("confidence", 0.8) or 0.8),
        effort=Effort.medium, impact=["security"] if agent == AgentName.vuln else ["correctness"],
        source="agent",
    )


class _StreamingAgent(BaseAgent):
    """Shared behaviour: emit the static baseline, then stream new findings."""

    async def _emit_baseline(self, ctx: AnalysisContext, emit: Emit, *, pace: float = 0.12) -> list[Finding]:
        baseline = ctx.static.findings_by_agent(self.name)
        emitted = []
        for i, f in enumerate(baseline):
            await self._emit_finding(emit, f)
            emitted.append(f)
            await self._emit_update(
                emit, AgentState.streaming, f"Found: {f.title}",
                min(0.4, 0.1 + i * 0.05), findings=len(emitted),
            )
            await asyncio.sleep(self._pace(pace))
        return emitted

    async def _stream_new(self, emit: Emit, new: list[Finding], base_count: int, *, pace: float = 0.18) -> None:
        for j, f in enumerate(new):
            await self._emit_finding(emit, f)
            await self._emit_update(
                emit, AgentState.streaming, f"Found: {f.title}",
                min(0.95, 0.5 + j * 0.12), findings=base_count + j + 1,
            )
            await asyncio.sleep(self._pace(pace))


# --------------------------------------------------------------------------- #
# MapperAgent
# --------------------------------------------------------------------------- #
class MapperAgent(_StreamingAgent):
    name = AgentName.mapper
    label = "MapperAgent"
    icon = "map"
    sim_duration = 2600.0

    async def _run_llm(self, ctx, client: CerebrasClient, emit) -> AgentResult:
        baseline = await self._emit_baseline(ctx, emit)
        await self._emit_update(emit, AgentState.streaming, "Mapping architecture…", 0.5)
        user = (
            f"{ctx.repo_map}\n\n## README (excerpt)\n{ctx.readme[:3000]}\n\n"
            f"## Graph stats\nnodes={len(ctx.static.graph.nodes)} edges={len(ctx.static.graph.edges)} "
            f"cycles={len(ctx.static.graph.cycles)} layers={ctx.static.graph.layers}\n\n"
            "Produce the architecture model."
        )
        images = [img.data_uri for img in ctx.images][:2]
        res = await client.chat_json(
            system=prompts.MAPPER, user=user, schema=schemas.MAPPER_SCHEMA,
            schema_name="architecture", images=images or None,
        )
        if not res.ok:
            return await self._run_sim(ctx, emit)
        extra = {
            "summary": res.data.get("summary", ""),
            "data_flows": res.data.get("data_flows", []),
            "components": res.data.get("components", []),
            "image_insight": res.data.get("image_insight", ""),
        }
        return AgentResult(agent=self.name, findings=baseline, extra=extra, stats=res.stats)

    async def _run_sim(self, ctx, emit) -> AgentResult:
        baseline = await self._emit_baseline(ctx, emit)
        await self._emit_update(emit, AgentState.streaming, "Mapping architecture…", 0.6)
        await asyncio.sleep(self._pace(0.5))
        extra = simulate.mapper_narrative(ctx)
        return AgentResult(agent=self.name, findings=baseline, extra=extra,
                           stats=simulate.sim_stats("mapper" + ctx.meta.name, extra["summary"]))

    def _done_message(self, result):
        comps = len(result.extra.get("components", []))
        return f"Mapped {comps} components"


# --------------------------------------------------------------------------- #
# BugHunter
# --------------------------------------------------------------------------- #
class BugHunterAgent(_StreamingAgent):
    name = AgentName.bughunter
    label = "BugHunter"
    icon = "bug"
    sim_duration = 2400.0

    async def _run_llm(self, ctx, client, emit) -> AgentResult:
        baseline = await self._emit_baseline(ctx, emit)
        await self._emit_update(emit, AgentState.streaming, "Hunting for defects…", 0.5)
        user = f"{ctx.repo_map}\n\n## Source under review\n{ctx.hotspot_text}\n\nReport correctness bugs."
        res = await client.chat_json(system=prompts.BUGHUNTER, user=user, schema=schemas.BUG_SCHEMA, schema_name="bugs")
        if not res.ok:
            return await self._run_sim(ctx, emit)
        valid = set(ctx.static.facts.keys())
        new = [f for f in (_finding_from_llm(self.name, d, valid) for d in res.data.get("findings", [])) if f]
        new = _dedup_against(new, baseline)
        await self._stream_new(emit, new, len(baseline))
        return AgentResult(agent=self.name, findings=baseline + new, stats=res.stats)

    async def _run_sim(self, ctx, emit) -> AgentResult:
        baseline = await self._emit_baseline(ctx, emit)
        await self._emit_update(emit, AgentState.streaming, "Hunting for defects…", 0.55)
        new = _dedup_against(simulate.deep_bug_findings(ctx), baseline)
        await self._stream_new(emit, new, len(baseline))
        return AgentResult(agent=self.name, findings=baseline + new,
                           stats=simulate.sim_stats("bug" + ctx.meta.name, ctx.hotspot_text[:2000]))


# --------------------------------------------------------------------------- #
# VulnAgent
# --------------------------------------------------------------------------- #
class VulnAgent(_StreamingAgent):
    name = AgentName.vuln
    label = "VulnAgent"
    icon = "shield"
    sim_duration = 2500.0

    async def _run_llm(self, ctx, client, emit) -> AgentResult:
        baseline = await self._emit_baseline(ctx, emit)
        await self._emit_update(emit, AgentState.streaming, "Auditing security…", 0.5)
        manifests = "\n".join(f"### {k}\n{v[:1200]}" for k, v in ctx.bundle.config_blobs.items())
        user = (f"{ctx.repo_map}\n\n## Source under review\n{ctx.hotspot_text}\n\n"
                f"## Dependency manifests\n{manifests}\n\nReport security vulnerabilities.")
        images = [img.data_uri for img in ctx.images if "deploy" in img.rel_path.lower() or "infra" in img.rel_path.lower()][:1]
        res = await client.chat_json(system=prompts.VULN, user=user, schema=schemas.VULN_SCHEMA,
                                     schema_name="vulns", images=images or None)
        if not res.ok:
            return await self._run_sim(ctx, emit)
        valid = set(ctx.static.facts.keys())
        new = [f for f in (_finding_from_llm(self.name, d, valid) for d in res.data.get("findings", [])) if f]
        for f in new:
            f.impact = ["security"]
            f.tags = ["security"]
        new = _dedup_against(new, baseline)
        await self._stream_new(emit, new, len(baseline))
        return AgentResult(agent=self.name, findings=baseline + new, stats=res.stats)

    async def _run_sim(self, ctx, emit) -> AgentResult:
        baseline = await self._emit_baseline(ctx, emit)
        await self._emit_update(emit, AgentState.streaming, "Auditing security…", 0.55)
        new = _dedup_against(simulate.deep_vuln_findings(ctx), baseline)
        await self._stream_new(emit, new, len(baseline))
        return AgentResult(agent=self.name, findings=baseline + new,
                           stats=simulate.sim_stats("vuln" + ctx.meta.name, ctx.hotspot_text[:2000]))


# --------------------------------------------------------------------------- #
# DebtAgent
# --------------------------------------------------------------------------- #
class DebtAgent(_StreamingAgent):
    name = AgentName.debt
    label = "DebtAgent"
    icon = "layers"
    sim_duration = 2300.0

    async def _run_llm(self, ctx, client, emit) -> AgentResult:
        baseline = await self._emit_baseline(ctx, emit)
        await self._emit_update(emit, AgentState.streaming, "Scoring technical debt…", 0.5)
        debt_rows = "\n".join(
            f"- {d.file} · debt {d.debt_score:.0f} · loc {d.loc} · cx {d.complexity:.0f} · {', '.join(d.classification)}"
            for d in ctx.static.debt[:15]
        )
        user = f"{ctx.repo_map}\n\n## Debt-ranked files\n{debt_rows}\n\nAssess the debt profile."
        res = await client.chat_json(system=prompts.DEBT, user=user, schema=schemas.DEBT_SCHEMA, schema_name="debt")
        if not res.ok:
            return await self._run_sim(ctx, emit)
        extra = {"summary": res.data.get("summary", ""), "items": res.data.get("items", [])}
        return AgentResult(agent=self.name, findings=baseline, extra=extra, stats=res.stats)

    async def _run_sim(self, ctx, emit) -> AgentResult:
        baseline = await self._emit_baseline(ctx, emit)
        await self._emit_update(emit, AgentState.streaming, "Scoring technical debt…", 0.6)
        await asyncio.sleep(self._pace(0.4))
        extra = simulate.debt_narrative(ctx)
        return AgentResult(agent=self.name, findings=baseline, extra=extra,
                           stats=simulate.sim_stats("debt" + ctx.meta.name, extra["summary"]))

    def _done_message(self, result):
        days = sum(d.remediation_days for d in [])  # filled by orchestrator
        return f"Scored {len(result.findings)} debt hotspots" if result.findings else "Debt profile scored"


# --------------------------------------------------------------------------- #
# RefactorAgent
# --------------------------------------------------------------------------- #
class RefactorAgent(_StreamingAgent):
    name = AgentName.refactor
    label = "RefactorAgent"
    icon = "scissors"
    sim_duration = 3000.0

    def __init__(self, live_findings: list[Finding] | None = None):
        # The confirmed findings handed off by the earlier wave (Bug/Vuln) +
        # the Verifier. Falls back to the static baseline when run standalone.
        self._live_findings = live_findings

    def _source_findings(self, ctx) -> list[Finding]:
        return self._live_findings if self._live_findings is not None else ctx.static.findings

    async def _run_llm(self, ctx, client, emit) -> AgentResult:
        await self._emit_update(emit, AgentState.streaming, "Drafting refactors…", 0.4)
        src = self._source_findings(ctx)
        top = sorted(src, key=lambda f: f.severity.weight, reverse=True)[:6]
        if self._live_findings is not None and top:
            await self._emit_message(
                emit, recipient=AgentName.verifier, kind="handoff",
                text=f"Acting on {len(top)} confirmed high-severity findings — drafting fixes.")
        finding_ctx = "\n".join(
            f"- [{f.severity.value}] {f.title} @ {f.file}:{f.line_start} :: {f.code_snippet or ''}" for f in top
        )
        user = (f"## Priority findings\n{finding_ctx}\n\n## Relevant source\n{ctx.hotspot_text[:8000]}\n\n"
                "Produce concrete before/after refactors.")
        res = await client.chat_json(system=prompts.REFACTOR, user=user, schema=schemas.REFACTOR_SCHEMA,
                                     schema_name="refactors")
        if not res.ok:
            return await self._run_sim(ctx, emit)
        refactors = []
        for d in res.data.get("refactors", []):
            if not d.get("after_code"):
                continue
            r = RefactorSuggestion(
                id=_fid("ref", d.get("file"), d.get("title")),
                title=d.get("title", "Refactor"), file=d.get("file") or None,
                language=d.get("language", "python"), rationale=d.get("rationale", ""),
                before_code=d.get("before_code", ""), after_code=d.get("after_code", ""),
                effort=_coerce_effort(d.get("effort")), impact=d.get("impact", []),
                loc_reduction=int(d.get("loc_reduction", 0) or 0),
                test_suggestion=d.get("test_suggestion") or None,
            )
            refactors.append(r)
            await self._emit_refactor(emit, r)
            await self._emit_update(emit, AgentState.streaming, f"Refactor: {r.title}",
                                    min(0.95, 0.5 + len(refactors) * 0.15))
            await asyncio.sleep(self._pace(0.2))
        if not refactors:
            return await self._run_sim(ctx, emit)
        return AgentResult(agent=self.name, refactors=refactors, stats=res.stats)

    async def _run_sim(self, ctx, emit) -> AgentResult:
        await self._emit_update(emit, AgentState.streaming, "Drafting refactors…", 0.45)
        src = self._source_findings(ctx)
        if self._live_findings is not None and src:
            await self._emit_message(
                emit, recipient=AgentName.verifier, kind="handoff",
                text=f"Acting on {min(len(src), 6)} confirmed findings — drafting fixes.")
        refactors = simulate.refactors_from_findings(ctx, src)
        for i, r in enumerate(refactors):
            await self._emit_refactor(emit, r)
            await self._emit_update(emit, AgentState.streaming, f"Refactor: {r.title}",
                                    min(0.95, 0.5 + i * 0.15))
            await asyncio.sleep(self._pace(0.35))
        return AgentResult(agent=self.name, refactors=refactors,
                           stats=simulate.sim_stats("refactor" + ctx.meta.name,
                                                    "".join(r.after_code for r in refactors)))

    def _done_message(self, result):
        return f"Drafted {len(result.refactors)} refactors"


# --------------------------------------------------------------------------- #
# UXAgent — screenshots → vision critique of the running interface
# --------------------------------------------------------------------------- #
def _clamp01(v) -> float:
    try:
        return max(0.0, min(1.0, float(v)))
    except (TypeError, ValueError):
        return 0.0


def _ui_grade(score: int) -> str:
    return "A" if score >= 90 else "B" if score >= 80 else "C" if score >= 68 else "D" if score >= 52 else "F"


def _merge_stats(stats_list: list[CallStats]) -> CallStats:
    if not stats_list:
        return CallStats()
    ct = sum(s.completion_tokens for s in stats_list)
    pt = sum(s.prompt_tokens for s in stats_list)
    dur = max((s.duration_ms for s in stats_list), default=0.0)
    tps = (sum(s.tokens_per_sec * s.completion_tokens for s in stats_list) / ct) if ct else 0.0
    return CallStats(prompt_tokens=pt, completion_tokens=ct, total_tokens=ct + pt,
                     duration_ms=dur, tokens_per_sec=round(tps, 1), model=stats_list[0].model)


@dataclass
class _RecordingResult:
    model: "UIRecording"
    findings: list
    stats: object = None


@dataclass
class _SimShot:
    """Stand-in screenshot used when an interface is detected but can't be captured."""
    id: str
    label: str
    route: str = "/"
    viewport: str = "desktop"
    width: int = 0
    height: int = 0
    data_uri: str = ""


class UXAgent(BaseAgent):
    name = AgentName.ux
    label = "UXAgent"
    icon = "monitor"
    sim_duration = 2800.0

    def __init__(self, detection, capture_task):
        self._detection = detection
        self._capture_task = capture_task

    async def _await_capture(self):
        try:
            return await self._capture_task
        except Exception:  # noqa: BLE001
            return None

    async def _run_llm(self, ctx, client, emit) -> AgentResult:
        return await self._capture_and_analyze(ctx, emit, client=client)

    async def _run_sim(self, ctx, emit) -> AgentResult:
        return await self._capture_and_analyze(ctx, emit, client=None)

    async def _capture_and_analyze(self, ctx, emit, *, client) -> AgentResult:
        det = self._detection
        await self._emit_update(emit, AgentState.streaming, "Capturing the interface…", 0.2)
        cap = await self._await_capture()
        shots_raw = list(cap.shots) if cap else []
        method = cap.method if cap else "none"
        served_url = cap.served_url if cap else None
        notes = (cap.notes if cap else None) or det.reason

        # No interface at all → report cleanly and bail.
        if not shots_raw and not det.has_interface:
            report = InterfaceReport(
                has_interface=False, capture_method="none", framework=det.framework,
                summary="No web interface detected in this repository.", notes=notes,
            )
            return AgentResult(agent=self.name, extra={"interface": report}, count=0,
                               stats=simulate.sim_stats("ux" + ctx.meta.name, "no interface"))

        # Interface detected but capture failed → simulate a representative frame.
        if not shots_raw:
            method = "simulated"
            shots_raw = [
                _SimShot(id="sim-shot-0", label=f"{det.framework or 'App'} · Desktop", viewport="desktop"),
                _SimShot(id="sim-shot-1", label=f"{det.framework or 'App'} · Mobile", viewport="mobile"),
            ]

        screenshots: list[UIScreenshot] = []
        all_findings: list[UIFinding] = []
        stats_list: list[CallStats] = []
        summaries: list[str] = []

        for i, sh in enumerate(shots_raw):
            await self._emit_update(emit, AgentState.streaming, f"Reviewing {sh.label}…", min(0.9, 0.3 + i * 0.18))
            shot = UIScreenshot(
                id=sh.id, label=sh.label, route=getattr(sh, "route", "/"),
                viewport=getattr(sh, "viewport", "desktop"), width=getattr(sh, "width", 0),
                height=getattr(sh, "height", 0), data_uri=getattr(sh, "data_uri", ""),
            )
            await self._emit_ui_screenshot(emit, shot)

            if client is not None and getattr(sh, "data_uri", ""):
                findings, summary, stats = await self._analyze_llm(client, sh)
                if stats is not None:
                    stats_list.append(stats)
            else:
                findings = simulate.ux_findings(ctx.meta.name + method, sh.id, getattr(sh, "viewport", "desktop"))
                summary = ""
                stats_list.append(simulate.sim_stats("ux" + sh.id, " ".join(f.title for f in findings)))

            for f in findings:
                f.screenshot_id = sh.id
                await self._emit_ui_finding(emit, f)
                await asyncio.sleep(self._pace(0.05))
            shot.findings = findings
            screenshots.append(shot)
            all_findings.extend(findings)
            if summary:
                summaries.append(summary)

        # --- VIDEO modality: temporal critique of an interaction recording ---
        recording = await self._build_recording(ctx, emit, cap, det, client)
        if recording:
            all_findings.extend(recording.findings)
            if recording.stats is not None:
                stats_list.append(recording.stats)

        score = simulate.interface_score(all_findings)
        summary_text = summaries[0] if summaries else simulate.interface_summary(det.framework, method, all_findings)
        report = InterfaceReport(
            has_interface=True, framework=det.framework, capture_method=method, served_url=served_url,
            score=score, grade=_ui_grade(score), summary=summary_text,
            screenshots=screenshots, recording=recording.model if recording else None,
            finding_count=len(all_findings), notes=notes,
        )
        stats = _merge_stats(stats_list) if stats_list else simulate.sim_stats("ux" + ctx.meta.name, summary_text)
        return AgentResult(agent=self.name, extra={"interface": report}, count=len(all_findings), stats=stats)

    async def _build_recording(self, ctx, emit, cap, det, client):
        """Assemble the UIRecording (video modality) and run a temporal critique.

        Returns a small holder with .model (UIRecording), .findings, .stats — or
        None when there is no interface at all."""
        frames = list(cap.frames) if cap else []
        script = list(cap.script) if cap else []
        rec_id = "recording-0"
        await self._emit_update(emit, AgentState.streaming, "Reviewing the interaction recording…", 0.92)

        if frames and client is not None:
            findings, summary, stats = await self._analyze_video_llm(client, frames, script)
            captured = True
        elif frames:
            findings = simulate.video_findings(ctx.meta.name, rec_id)
            summary = simulate.video_summary(findings)
            stats = simulate.sim_stats("vid" + ctx.meta.name, summary)
            captured = True
        else:
            # No live frames — synthesize a representative recording so the video
            # modality is always present when an interface exists.
            findings = simulate.video_findings(ctx.meta.name + "sim", rec_id)
            summary = simulate.video_summary(findings)
            stats = simulate.sim_stats("vid" + ctx.meta.name, summary)
            captured = False

        for f in findings:
            f.screenshot_id = rec_id
            await self._emit_ui_finding(emit, f)
            await asyncio.sleep(self._pace(0.05))

        rec = UIRecording(
            id=rec_id, label="Interaction recording", route=(script[0] if script else "/"),
            script=script or ["load", "scroll", "interact"], frames=frames,
            fps=2.0, duration_ms=round(cap.record_ms if cap else 0.0, 1),
            summary=summary, findings=findings, captured=captured,
        )
        await emit(WSEvent(type="ui_recording", data=rec.model_dump(mode="json"), ts=time.time()))
        return _RecordingResult(model=rec, findings=findings, stats=stats)

    async def _analyze_video_llm(self, client: CerebrasClient, frames: list[str], script: list[str]):
        steps = " → ".join(script) if script else "load → scroll → interact"
        user = (
            "These images are SEQUENTIAL keyframes from a short interaction recording of a running web app "
            f"(the user flow: {steps}). Review the interaction *over time* for temporal problems a single "
            "screenshot would miss: layout shift / content jumping on load, janky or missing transitions, "
            "missing hover/active affordances, and broken responsive behavior while scrolling. "
            "Return findings (region optional, use 0s) and a one-sentence summary of the interaction quality."
        )
        res = await client.chat_json(
            system=prompts.UX, user=user, schema=schemas.UX_SCHEMA, schema_name="ux",
            images=frames[:5],
        )
        if not res.ok:
            sim = simulate.video_findings("vid", "recording-0")
            return sim, simulate.video_summary(sim), None
        findings: list[UIFinding] = []
        for d in res.data.get("findings", []):
            findings.append(UIFinding(
                id=_fid("vid", "recording-0", d.get("title")),
                title=(d.get("title") or "Interaction issue").strip(),
                category=d.get("category") or "Polish",
                severity=_coerce_severity(d.get("severity", "medium")),
                description=(d.get("description") or "").strip(),
                suggestion=(d.get("suggestion") or "").strip(),
                confidence=float(d.get("confidence", 0.8) or 0.8),
                screenshot_id="recording-0",
            ))
        return findings, (res.data.get("summary") or "").strip(), res.stats

    async def _analyze_llm(self, client: CerebrasClient, sh):
        user = (
            "Review this screenshot of a running application for UI/UX problems and 'AI slop'. "
            f"Screen: {sh.label} (viewport: {getattr(sh, 'viewport', 'desktop')}). "
            "Return findings with fractional region boxes and a one-sentence summary."
        )
        res = await client.chat_json(
            system=prompts.UX, user=user, schema=schemas.UX_SCHEMA, schema_name="ux",
            images=[sh.data_uri],
        )
        if not res.ok:
            sim = simulate.ux_findings("ux" + sh.id, sh.id, getattr(sh, "viewport", "desktop"))
            return sim, "", None
        findings: list[UIFinding] = []
        for d in res.data.get("findings", []):
            reg = d.get("region") or {}
            findings.append(UIFinding(
                id=_fid("ux", sh.id, d.get("title")),
                title=(d.get("title") or "UI issue").strip(),
                category=d.get("category") or "Polish",
                severity=_coerce_severity(d.get("severity", "medium")),
                description=(d.get("description") or "").strip(),
                suggestion=(d.get("suggestion") or "").strip(),
                confidence=float(d.get("confidence", 0.8) or 0.8),
                screenshot_id=sh.id,
                region=UIRegion(x=_clamp01(reg.get("x")), y=_clamp01(reg.get("y")),
                                w=_clamp01(reg.get("w")), h=_clamp01(reg.get("h"))),
            ))
        return findings, (res.data.get("summary") or "").strip(), res.stats

    def _done_message(self, result):
        rep = result.extra.get("interface")
        if not rep or not rep.has_interface:
            return "No interface detected"
        return f"Reviewed {len(rep.screenshots)} screen(s) · {rep.finding_count} issues"


# --------------------------------------------------------------------------- #
# SupervisorAgent — plans the run and assigns focus to the swarm (runs first)
# --------------------------------------------------------------------------- #
class SupervisorAgent(BaseAgent):
    name = AgentName.supervisor
    label = "Supervisor"
    icon = "compass"
    sim_duration = 1400.0

    async def _emit_plan(self, ctx, emit, plan: dict, stats) -> AgentResult:
        from ..models import AgentName as AN

        await emit(WSEvent(type="plan", data={
            "summary": plan.get("summary", ""),
            "hotspots": plan.get("hotspots", []),
            "steps": [{"agent": a.get("agent"), "focus": a.get("focus"), "files": []}
                      for a in plan.get("assignments", [])],
        }, ts=_now_ts()))
        # Coordination messages — the Supervisor dispatching the swarm.
        for a in plan.get("assignments", []):
            try:
                recipient = AN(a.get("agent"))
            except ValueError:
                continue
            await self._emit_message(emit, recipient=recipient, kind="plan", text=a.get("focus", ""))
            await asyncio.sleep(self._pace(0.05))
        return AgentResult(agent=self.name, extra={"plan": plan, "ttft_ms": getattr(stats, "ttft_ms", 0.0)}, stats=stats)

    async def _run_llm(self, ctx, client, emit) -> AgentResult:
        await self._emit_update(emit, AgentState.streaming, "Planning the run…", 0.4)
        debt_rows = "\n".join(f"- {d.file} · debt {d.debt_score:.0f} · {', '.join(d.classification)}"
                              for d in ctx.static.debt[:8])
        sev = {}
        for f in ctx.static.findings:
            sev[f.severity.value] = sev.get(f.severity.value, 0) + 1
        user = (f"{ctx.repo_map}\n\n## Static signals\nfindings={dict(sev)} "
                f"cycles={len(ctx.static.graph.cycles)} god_objects="
                f"{sum(1 for n in ctx.static.graph.nodes if n.is_god_object)}\n\n## Debt-ranked files\n{debt_rows}\n\n"
                "Produce the coordination plan.")
        res = await client.chat_json(system=prompts.SUPERVISOR, user=user, schema=schemas.PLAN_SCHEMA,
                                     schema_name="plan", stream=True)
        if not res.ok:
            return await self._run_sim(ctx, emit)
        return await self._emit_plan(ctx, emit, res.data, res.stats)

    async def _run_sim(self, ctx, emit) -> AgentResult:
        await self._emit_update(emit, AgentState.streaming, "Planning the run…", 0.5)
        await asyncio.sleep(self._pace(0.3))
        plan = simulate.plan_narrative(ctx)
        stats = simulate.sim_stats("plan" + ctx.meta.name, plan["summary"])
        return await self._emit_plan(ctx, emit, plan, stats)

    def _done_message(self, result):
        plan = result.extra.get("plan", {})
        return f"Dispatched {len(plan.get('assignments', []))} agents · {len(plan.get('hotspots', []))} hotspots"


# --------------------------------------------------------------------------- #
# VerifierAgent — adversarially cross-checks the swarm's findings (wave 2)
# --------------------------------------------------------------------------- #
class VerifierAgent(BaseAgent):
    name = AgentName.verifier
    label = "Verifier"
    icon = "shield-check"
    sim_duration = 2000.0

    def __init__(self, findings: list[Finding]):
        self._findings = findings

    async def _emit_verdicts(self, emit, summary: str, verdicts: list[dict]) -> AgentResult:
        by_id = {f.id: f for f in self._findings}
        confirmed = downgraded = dropped = 0
        for v in verdicts:
            f = by_id.get(v.get("id"))
            verdict = v.get("verdict", "confirmed")
            if verdict == "dropped":
                dropped += 1
            elif verdict == "downgraded":
                downgraded += 1
            else:
                confirmed += 1
            if f is not None and verdict != "confirmed":
                # Surface the interesting calls (drops / downgrades) in the feed.
                await self._emit_message(
                    emit, recipient=f.agent, kind="verify",
                    text=f"{verdict.capitalize()}: \"{f.title}\" — {v.get('note', '')}", ref_id=f.id)
                await asyncio.sleep(self._pace(0.04))
        await emit(WSEvent(type="verify", data={
            "summary": summary, "confirmed": confirmed, "downgraded": downgraded,
            "dropped": dropped, "verdicts": verdicts,
        }, ts=_now_ts()))
        return AgentResult(
            agent=self.name,
            extra={"verdicts": verdicts, "summary": summary,
                   "counts": {"confirmed": confirmed, "downgraded": downgraded, "dropped": dropped}},
            count=confirmed,
            stats=simulate.sim_stats("verify", summary),
        )

    async def _run_llm(self, ctx, client, emit) -> AgentResult:
        await self._emit_update(emit, AgentState.streaming, "Cross-checking findings…", 0.4)
        if not self._findings:
            return await self._emit_verdicts(emit, "No findings to verify.", [])
        listing = "\n".join(
            f"- id={f.id} [{f.severity.value}] {f.title} @ {f.file}:{f.line_start} :: {f.description[:160]}"
            for f in self._findings[:40]
        )
        user = f"## Findings to verify\n{listing}\n\nReturn a verdict for each id."
        res = await client.chat_json(system=prompts.VERIFIER, user=user, schema=schemas.VERIFY_SCHEMA,
                                     schema_name="verify")
        if not res.ok:
            return await self._run_sim(ctx, emit)
        result = await self._emit_verdicts(emit, res.data.get("summary", ""), res.data.get("verdicts", []))
        result.stats = res.stats
        return result

    async def _run_sim(self, ctx, emit) -> AgentResult:
        await self._emit_update(emit, AgentState.streaming, "Cross-checking findings…", 0.5)
        data = simulate.verifier_verdicts(self._findings)
        await asyncio.sleep(self._pace(0.3))
        return await self._emit_verdicts(emit, data["summary"], data["verdicts"])

    def _done_message(self, result):
        c = result.extra.get("counts", {})
        return f"Confirmed {c.get('confirmed', 0)} · dropped {c.get('dropped', 0)} false positives"


# --------------------------------------------------------------------------- #
# ContextExporter (synthesis — runs after the others)
# --------------------------------------------------------------------------- #
class ExporterAgent(BaseAgent):
    name = AgentName.exporter
    label = "ContextExporter"
    icon = "package"
    sim_duration = 2200.0

    def __init__(self, all_findings, refactors, health):
        self._all = all_findings
        self._refactors = refactors
        self._health = health

    async def _run_llm(self, ctx, client, emit) -> AgentResult:
        await self._emit_update(emit, AgentState.streaming, "Writing the remediation brief…", 0.4)
        top = sorted(self._all, key=lambda f: f.severity.weight, reverse=True)[:12]
        issue_ctx = "\n".join(f"- [{f.severity.value}] {f.title} @ {f.file}:{f.line_start}" for f in top)
        user = (f"{ctx.repo_map[:2200]}\n\n## Health: {self._health.overall}/100 ({self._health.grade})\n"
                f"## Top issues\n{issue_ctx}\n\nWrite the remediation brief narrative and fix strategy.")
        res = await client.chat_json(system=prompts.EXPORTER, user=user, schema=schemas.EXPORT_SCHEMA,
                                     schema_name="context", max_tokens=4096)
        if not res.ok:
            return await self._run_sim(ctx, emit)
        return AgentResult(agent=self.name, extra=dict(res.data), stats=res.stats)

    async def _run_sim(self, ctx, emit) -> AgentResult:
        await self._emit_update(emit, AgentState.streaming, "Writing the remediation brief…", 0.5)
        await asyncio.sleep(self._pace(0.6))
        extra = simulate.export_package(ctx, self._all, self._refactors, self._health)
        return AgentResult(agent=self.name, extra=extra,
                           stats=simulate.sim_stats("export" + ctx.meta.name, extra["codebase_summary"]))

    def _done_message(self, result):
        return "Remediation brief ready"


# --------------------------------------------------------------------------- #
def _dedup_against(new: list[Finding], existing: list[Finding]) -> list[Finding]:
    seen = {(f.file, f.line_start, f.title.lower()) for f in existing}
    out = []
    for f in new:
        key = (f.file, f.line_start, f.title.lower())
        if key in seen:
            continue
        seen.add(key)
        out.append(f)
    return out
