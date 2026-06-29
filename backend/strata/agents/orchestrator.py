"""OrchestratorAgent — ingests, fans out the swarm, synthesizes the report.

Runs the five analysis agents concurrently (asyncio.gather) so all inference
happens in parallel — the architectural reason Cerebras speed is load-bearing
— then runs the ContextExporter synthesis step. Streams every event to the
client via ``emit`` and returns the assembled ``AnalysisReport``.
"""
from __future__ import annotations

import time
from typing import Awaitable, Callable

from ..analysis.engine import StaticAnalysis, run_static_analysis
from ..analysis.health import compute_health
from ..analysis.interface import detect_interface
from ..analysis.ui_capture import capture_interface
from ..cerebras_client import CerebrasClient
from ..config import Settings
from ..ingestion.walker import RepoBundle
from ..models import (
    AgentMessage,
    AgentName,
    AgentState,
    AgentStatus,
    AnalysisPlan,
    AnalysisReport,
    CodebaseMeta,
    Finding,
    HealthScore,
    InterfaceReport,
    LanguageStat,
    PlanStep,
    Severity,
    SpeedComparison,
    WSEvent,
)
from .agents import (
    BugHunterAgent,
    DebtAgent,
    ExporterAgent,
    MapperAgent,
    RefactorAgent,
    SupervisorAgent,
    UXAgent,
    VerifierAgent,
    VulnAgent,
)
from .base import AgentResult
from .context import AnalysisContext, build_context

Emit = Callable[[WSEvent], Awaitable[None]]

_ENTRYPOINT_HINTS = (
    "main.py", "app.py", "manage.py", "server.py", "__main__.py", "wsgi.py", "asgi.py",
    "index.ts", "index.js", "main.ts", "main.go", "main.rs", "cmd/", "app.ts",
)

_AGENT_META = [
    (AgentName.supervisor, "Supervisor", "compass"),
    (AgentName.mapper, "MapperAgent", "map"),
    (AgentName.bughunter, "BugHunter", "bug"),
    (AgentName.vuln, "VulnAgent", "shield"),
    (AgentName.debt, "DebtAgent", "layers"),
    (AgentName.ux, "UXAgent", "monitor"),
    (AgentName.refactor, "RefactorAgent", "scissors"),
    (AgentName.verifier, "Verifier", "shield-check"),
    (AgentName.exporter, "ContextExporter", "package"),
]


async def _noop_emit(_: WSEvent) -> None:  # pragma: no cover - default sink
    return None


class Orchestrator:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.client = CerebrasClient(settings)

    @property
    def engine(self) -> str:
        return "cerebras" if self.client.available else "simulation"

    def build_meta(self, analysis_id: str, bundle: RepoBundle, *, source: str, url: str | None) -> CodebaseMeta:
        breakdown = bundle.language_breakdown()
        total_loc = sum(loc for _, loc in breakdown.values()) or 1
        langs = [
            LanguageStat(language=lang, files=files, loc=loc, pct=round(loc / total_loc * 100, 1))
            for lang, (files, loc) in sorted(breakdown.items(), key=lambda kv: kv[1][1], reverse=True)
        ]
        primary = langs[0].language if langs else None
        entrypoints = [
            f.rel_path for f in bundle.source_files
            if any(h in f.rel_path.lower() for h in _ENTRYPOINT_HINTS)
        ][:6]
        return CodebaseMeta(
            id=analysis_id, name=bundle.name, source=source, url=url,
            description=_first_readme_line(bundle.readme),
            total_loc=bundle.total_loc, file_count=len(bundle.source_files),
            languages=langs, primary_language=primary,
            has_images=bool(bundle.images), image_count=len(bundle.images),
            entrypoints=entrypoints,
        )

    async def run(
        self, analysis_id: str, bundle: RepoBundle, *,
        source: str = "github", url: str | None = None, emit: Emit | None = None,
    ) -> AnalysisReport:
        base_emit = emit or _noop_emit
        t_start = time.perf_counter()

        # Wrap emit to transparently capture coordination state (plan + the live
        # message feed) for the final report, without threading it everywhere.
        captured_messages: list[AgentMessage] = []
        captured_plan: dict = {}

        async def emit(ev: WSEvent) -> None:
            if ev.type == "agent_message":
                try:
                    captured_messages.append(AgentMessage(**ev.data))
                except Exception:  # noqa: BLE001
                    pass
            elif ev.type == "plan":
                captured_plan.update(ev.data)
            await base_emit(ev)

        meta = self.build_meta(analysis_id, bundle, source=source, url=url)
        await emit(WSEvent(type="analysis_started", data={
            "id": analysis_id, "meta": meta.model_dump(mode="json"), "engine": self.engine,
            "agents": [{"agent": a.value, "label": l, "icon": i, "state": "queued"} for a, l, i in _AGENT_META],
        }, ts=time.time()))

        # --- ingestion / static analysis ---------------------------------- #
        await emit(WSEvent(type="ingestion", data={"stage": "parsing", "message":
            f"Parsed {meta.file_count} files · {meta.total_loc:,} LOC", "pct": 0.5}, ts=time.time()))
        static: StaticAnalysis = run_static_analysis(bundle)
        ctx = build_context(self.settings, bundle, static, meta)
        await emit(WSEvent(type="ingestion", data={"stage": "graph", "message":
            f"Built dependency graph · {len(static.graph.nodes)} nodes, {len(static.graph.edges)} edges"
            + (f" · {meta.image_count} image(s) for vision" if meta.has_images else ""),
            "pct": 1.0}, ts=time.time()))
        # Send the graph early so the canvas renders while agents work.
        await emit(WSEvent(type="graph", data=static.graph.model_dump(mode="json"), ts=time.time()))

        # GPU pace car — measures a real GPU TTFT/throughput in parallel so the
        # UI can show the live Cerebras-vs-GPU gap (the 'ghost' lanes).
        import asyncio as _aio
        from ..race import measure_pace
        pace_task = _aio.create_task(measure_pace(self.settings, emit))

        # --- interface capture (overlaps the whole swarm) ----------------- #
        import asyncio as _asyncio
        detection = detect_interface(bundle)
        if detection.has_interface:
            await emit(WSEvent(type="ingestion", data={"stage": "interface", "message":
                f"Detected {detection.framework} interface · capturing screenshots + recording", "pct": 1.0}, ts=time.time()))

        async def _ux_progress(msg: str) -> None:
            await emit(WSEvent(type="agent_update", data={
                "agent": "ux", "label": "UXAgent", "icon": "monitor",
                "state": "streaming", "message": msg, "progress": 0.35, "findings": 0,
            }, ts=time.time()))

        capture_task = _asyncio.create_task(capture_interface(bundle, detection, self.settings, _ux_progress))

        # The UX agent is browser-bound (render → screenshot → one vision call),
        # so it must NOT sit inside the wave-1 gather — that would make the fast
        # Cerebras text agents wait on the slow capture. Run it as its own task
        # that overlaps the entire swarm; it emits its own `ui` event the moment
        # it finishes, and we fold its result into the report at the very end.
        ux_task = _asyncio.create_task(UXAgent(detection, capture_task).run(ctx, self.client, emit))

        # --- PLANNING + WAVE 1 (concurrent) ------------------------------- #
        # The specialists don't read the Supervisor's plan, so running the
        # Supervisor as its own sequential round just burns a full network
        # round-trip (~0.8s). Instead we dispatch immediately and let the
        # Supervisor plan *alongside* the wave-1 fan-out.
        for a, _l, _i in _AGENT_META:
            if a in (AgentName.supervisor, AgentName.verifier, AgentName.exporter):
                continue
            await self._handoff(emit, AgentName.supervisor, a, "dispatch")

        supervisor = SupervisorAgent()
        wave1 = [MapperAgent(), BugHunterAgent(), VulnAgent(), DebtAgent()]
        t_agents = time.perf_counter()
        wave1_plus = await _gather([supervisor, *wave1], ctx, self.client, emit)
        sup_result = wave1_plus[0]
        results: list[AgentResult] = wave1_plus[1:]
        wave1_ms = (time.perf_counter() - t_agents) * 1000.0
        by_agent = {r.agent: r for r in results}

        # Findings discovered so far (static baseline + wave-1 semantic additions).
        findings = _merge_findings(static.findings, results)

        # --- WAVE 2: Refactor + Verifier consume the live findings -------- #
        for a in (AgentName.bughunter, AgentName.vuln, AgentName.debt):
            await self._handoff(emit, a, AgentName.verifier, "findings")
        t_wave2 = time.perf_counter()
        refactor_agent = RefactorAgent(live_findings=findings)
        verifier_agent = VerifierAgent(findings)
        wave2_results = await _gather([refactor_agent, verifier_agent], ctx, self.client, emit)
        wave2_ms = (time.perf_counter() - t_wave2) * 1000.0
        results.extend(wave2_results)
        by_agent.update({r.agent: r for r in wave2_results})

        refactors = next((r.refactors for r in wave2_results if r.agent == AgentName.refactor), [])
        verify_result = by_agent.get(AgentName.verifier)

        # Apply the Verifier's verdicts: drop false positives, downgrade over-rated.
        findings = _apply_verdicts(findings, verify_result)
        await self._handoff(emit, AgentName.verifier, AgentName.exporter, "verified")

        # Graph enrichment from mapper.
        mapper = by_agent.get(AgentName.mapper)
        if mapper and mapper.extra:
            static.graph.summary = mapper.extra.get("summary") or static.graph.summary
            static.graph.data_flows = mapper.extra.get("data_flows") or static.graph.data_flows
            static.graph.diagram_insight = mapper.extra.get("image_insight") or None
        if ctx.images:
            static.graph.diagram_data_uri = ctx.images[0].data_uri
            static.graph.diagram_name = ctx.images[0].rel_path

        # Debt narrative.
        debt_agent = by_agent.get(AgentName.debt)
        debt_summary = debt_agent.extra.get("summary", "") if debt_agent else ""
        if debt_agent and debt_agent.extra.get("items"):
            insight_by_file = {it["file"]: it["insight"] for it in debt_agent.extra["items"] if "file" in it}
            for d in static.debt:
                if d.file in insight_by_file:
                    d.summary = insight_by_file[d.file]

        # Health (computed on the verified finding set).
        health: HealthScore = compute_health(
            findings, static.graph, static.debt, static.dependencies, meta.total_loc
        )
        await emit(WSEvent(type="health", data=health.model_dump(mode="json"), ts=time.time()))

        # --- WAVE 3 — synthesis: ContextExporter -------------------------- #
        exporter = ExporterAgent(findings, refactors, health)
        exp_result = await exporter.run(ctx, self.client, emit)
        context_export = _build_context_export(
            exp_result, ctx, findings, refactors, static, debt_summary, health,
        )

        # --- agent statuses + speed --------------------------------------- #
        # Give the GPU pace car a brief grace to land, but NEVER let "Cerebras is
        # done" wait on the slow GPU — the overview's GPU lane falls back to the
        # modeled baseline if the measurement hasn't landed yet. By now the swarm
        # has run for several seconds, so the parallel pace call is normally long
        # done; we capture its real TTFT/throughput to compute the true speedup.
        pace = None
        try:
            pace = await _aio.wait_for(_aio.shield(pace_task), timeout=1.5)
        except Exception:  # noqa: BLE001
            pace = None  # leave it running in the background; do not block completion

        # Fold in the decoupled UX task. It overlapped the entire swarm and emits
        # its own live `ui` event, so this only collects the finished result for
        # the final report — bounded so a slow cold `npm install` can never hold
        # completion hostage.
        ux_result = None
        try:
            ux_result = await _aio.wait_for(_aio.shield(ux_task), timeout=25.0)
        except Exception:  # noqa: BLE001 — timeout or agent error: degrade gracefully
            if not ux_task.done():
                ux_task.cancel()
        if not capture_task.done():
            capture_task.cancel()
        ui_report: InterfaceReport = (
            ux_result.extra.get("interface") if ux_result and ux_result.extra else None
        ) or InterfaceReport(
            has_interface=detection.has_interface, framework=detection.framework,
            capture_method="none", notes="Interface capture didn't finish in time.",
        )
        if ux_result:
            results.append(ux_result)
            by_agent[AgentName.ux] = ux_result

        all_results = [sup_result] + results + [exp_result]
        statuses = _agent_statuses(all_results)
        concurrent_results = results[:len(wave1)]  # the wave-1 fan-out, run together
        wall_ms = (time.perf_counter() - t_start) * 1000.0
        speed = self._speed(all_results, concurrent_results, sup_result, wall_ms=wall_ms, pace=pace)
        await emit(WSEvent(type="speed", data=speed.model_dump(mode="json"), ts=time.time()))

        plan = _plan_from(captured_plan)
        report = AnalysisReport(
            id=analysis_id, meta=meta, health=health, graph=static.graph,
            findings=findings, refactors=refactors, debt=static.debt,
            dependencies=static.dependencies, ui=ui_report, context=context_export,
            agents=statuses, speed=speed, plan=plan, messages=captured_messages,
            created_at=_now_iso(), duration_ms=round(wall_ms, 1),
        )
        await emit(WSEvent(type="analysis_complete", data=report.model_dump(mode="json"), ts=time.time()))
        return report

    async def _handoff(self, emit: Emit, src: AgentName, dst: AgentName, label: str) -> None:
        await emit(WSEvent(type="handoff", data={
            "from": src.value, "to": dst.value, "label": label}, ts=time.time()))

    def _speed(self, all_results, concurrent_results, sup_result, *, wall_ms, pace=None) -> SpeedComparison:
        stats = [r.stats for r in all_results if r.stats.completion_tokens]
        total_tokens = sum(s.completion_tokens for s in stats)
        calls = len(stats)
        # Parallel inference time on Cerebras = the slowest single agent call
        # (they overlap), excluding the artificial UI streaming pacing.
        inference_ms = max((s.duration_ms for s in stats), default=wall_ms)
        cerebras_tps = (
            sum(s.tokens_per_sec * s.completion_tokens for s in stats) / total_tokens
            if total_tokens else 0.0
        )
        # Aggregate throughput = summed per-stream rate of the concurrent wave —
        # the headline "N agents generating M tok/s at once".
        aggregate_tps = sum(
            r.stats.tokens_per_sec for r in concurrent_results if r.stats.completion_tokens
        )
        # Real measured TTFT from the streamed Supervisor call (typical otherwise).
        ttft = getattr(sup_result.stats, "ttft_ms", 0.0) or 0.0
        if ttft <= 0.0:
            ttft = 340.0  # Cerebras-typical when not measured (sim)
        # The GPU runs the same swarm *in parallel*, just far slower — so its
        # wall-clock is a multiple of Cerebras's parallel inference time, not a
        # sequential sum. Prefer the *measured* GPU throughput from the pace car
        # (a real OpenRouter/Gemma stream fired in parallel at the start of the
        # run): the per-stream tok/s ratio is the honest slowdown. Fall back to
        # the calibrated model only when no real measurement landed.
        gpu_measured = bool(
            pace is not None and not pace.simulated and pace.tokens_per_sec > 0
        )
        if gpu_measured:
            gpu_tps = pace.tokens_per_sec
            slowdown = cerebras_tps / gpu_tps if cerebras_tps else self.settings.gpu_slowdown
            slowdown = max(1.0, slowdown)
        else:
            gpu_tps = self.settings.gpu_baseline_tps
            slowdown = self.settings.gpu_slowdown
        gpu_ms = inference_ms * slowdown
        speedup = slowdown
        return SpeedComparison(
            cerebras_ms=round(inference_ms, 1),
            cerebras_tps=round(cerebras_tps, 1),
            total_tokens=total_tokens, agent_calls=calls,
            gpu_baseline_ms=round(gpu_ms, 1), gpu_baseline_tps=round(gpu_tps, 1),
            gpu_measured=gpu_measured,
            speedup=round(speedup, 1), engine=self.engine,  # type: ignore[arg-type]
            model=self.settings.cerebras_model,
            ttft_ms=round(ttft, 1), aggregate_tps=round(aggregate_tps, 1), wall_ms=round(wall_ms, 1),
        )


# --------------------------------------------------------------------------- #
async def _gather(agents, ctx: AnalysisContext, client: CerebrasClient, emit: Emit) -> list[AgentResult]:
    import asyncio
    return await asyncio.gather(*(a.run(ctx, client, emit) for a in agents))


def _merge_findings(static_findings: list[Finding], results: list[AgentResult]) -> list[Finding]:
    merged: dict[tuple, Finding] = {}
    order: list[tuple] = []

    def add(f: Finding):
        key = (f.file, f.line_start, f.title.lower())
        if key not in merged:
            merged[key] = f
            order.append(key)

    for f in static_findings:
        add(f)
    for r in results:
        for f in r.findings:
            add(f)
    out = [merged[k] for k in order]
    out.sort(key=lambda f: (-f.severity.weight, f.file or "", f.line_start or 0))
    return out


_DOWNGRADE = {
    Severity.critical: Severity.high,
    Severity.high: Severity.medium,
    Severity.medium: Severity.low,
    Severity.low: Severity.info,
    Severity.info: Severity.info,
}


def _apply_verdicts(findings: list[Finding], verify_result: AgentResult | None) -> list[Finding]:
    """Apply the Verifier's verdicts: drop false positives, downgrade over-rated,
    annotate the rest. The finding set used for health + display is post-verify."""
    if not verify_result or not verify_result.extra:
        return findings
    verdicts = {v.get("id"): v for v in verify_result.extra.get("verdicts", [])}
    if not verdicts:
        return findings
    out: list[Finding] = []
    for f in findings:
        v = verdicts.get(f.id)
        if not v:
            out.append(f)
            continue
        verdict = v.get("verdict", "confirmed")
        if verdict == "dropped":
            continue  # false positive — removed from the verified set
        if verdict == "downgraded":
            f.severity = _DOWNGRADE.get(f.severity, f.severity)
        f.verified = True
        f.verdict = verdict
        f.verify_note = v.get("note") or None
        out.append(f)
    out.sort(key=lambda f: (-f.severity.weight, f.file or "", f.line_start or 0))
    return out


def _plan_from(data: dict) -> AnalysisPlan:
    if not data:
        return AnalysisPlan()
    steps: list[PlanStep] = []
    for s in data.get("steps", []):
        try:
            steps.append(PlanStep(agent=AgentName(s.get("agent")), focus=s.get("focus", ""),
                                  files=s.get("files", []) or []))
        except (ValueError, TypeError):
            continue
    return AnalysisPlan(summary=data.get("summary", ""), hotspots=data.get("hotspots", []), steps=steps)


def _agent_statuses(results: list[AgentResult]) -> list[AgentStatus]:
    label_icon = {a: (l, i) for a, l, i in _AGENT_META}
    statuses = []
    for r in results:
        label, icon = label_icon.get(r.agent, (r.agent.value, "dot"))
        if r.count is not None:
            n = r.count
        elif r.agent in (AgentName.refactor,):
            n = len(r.refactors)
        elif r.agent in (AgentName.mapper, AgentName.debt, AgentName.exporter):
            n = len(r.findings)
        else:
            n = len(r.findings)
        statuses.append(AgentStatus(
            agent=r.agent, label=label, icon=icon,
            state=AgentState.error if r.error else AgentState.done,
            message=r.error or "Done", progress=1.0, findings=n,
            tokens=r.stats.completion_tokens, tokens_per_sec=r.stats.tokens_per_sec,
            duration_ms=r.stats.duration_ms,
        ))
    return statuses


def _build_context_export(exp_result, ctx, findings, refactors, static, debt_summary, health):
    from ..agents import simulate
    from ..export.remediation import build_remediation_report
    from ..models import ContextExport, Severity

    base = simulate.export_package(ctx, findings, refactors, health)
    e = exp_result.extra or {}

    crit = [
        {"title": f.title, "severity": f.severity.value, "file": f.file,
         "line": f.line_start, "suggestion": f.suggestion}
        for f in findings if f.severity in (Severity.critical, Severity.high)
    ][:20]
    heatmap = [
        {"file": d.file, "debt_score": d.debt_score, "complexity": d.complexity,
         "loc": d.loc, "classification": d.classification, "remediation_days": d.remediation_days,
         "summary": d.summary}
        for d in static.debt[:20]
    ]
    roadmap = [
        {"title": r.title, "file": r.file, "effort": r.effort.value,
         "impact": r.impact, "loc_reduction": r.loc_reduction}
        for r in refactors
    ]
    summary = e.get("codebase_summary") or base["codebase_summary"]
    architecture = e.get("architecture_overview") or base["architecture_overview"]
    strategy = e.get("remediation_strategy") or base.get("remediation_strategy", "")

    # The headline Export deliverable: a complete, deterministic remediation brief
    # for an AI coding agent — every finding becomes an explicit, no-ambiguity task.
    remediation_report = build_remediation_report(
        meta=ctx.meta, health=health, findings=findings, refactors=refactors,
        dependencies=static.dependencies, summary=summary, architecture=architecture,
        strategy=strategy,
    )

    return ContextExport(
        codebase_summary=summary,
        architecture_overview=architecture,
        critical_issues=crit, debt_heatmap=heatmap, refactor_roadmap=roadmap,
        knowledge_gaps=e.get("knowledge_gaps") or base["knowledge_gaps"],
        onboarding_guide=e.get("onboarding_guide") or base["onboarding_guide"],
        llm_context_blob=e.get("llm_context_blob") or base["llm_context_blob"],
        remediation_report=remediation_report,
        remediation_strategy=strategy,
    )


def _first_readme_line(readme: str | None) -> str | None:
    if not readme:
        return None
    for line in readme.splitlines():
        s = line.strip().lstrip("#").strip()
        if s and not s.startswith(("![", "[!", "<", "=")) and len(s) > 12:
            return s[:200]
    return None


def _now_iso() -> str:
    import datetime
    return datetime.datetime.now(datetime.timezone.utc).isoformat()
