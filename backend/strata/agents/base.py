"""Agent base class, result container and the streaming emit protocol."""
from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable

from ..cerebras_client import CallStats, CerebrasClient
from ..models import (
    AgentName,
    AgentState,
    Finding,
    RefactorSuggestion,
    UIFinding,
    UIScreenshot,
    WSEvent,
)
from .context import AnalysisContext

# emit(event) -> awaitable
Emit = Callable[[WSEvent], Awaitable[None]]


@dataclass
class AgentResult:
    agent: AgentName
    findings: list[Finding] = field(default_factory=list)
    refactors: list[RefactorSuggestion] = field(default_factory=list)
    extra: dict[str, Any] = field(default_factory=dict)
    stats: CallStats = field(default_factory=CallStats)
    error: str | None = None
    # Override for the "findings" count shown on the agent chip when the agent
    # doesn't emit plain Findings (e.g. the UX agent counts UI issues).
    count: int | None = None


class BaseAgent:
    name: AgentName
    label: str
    icon: str
    # rough wall-clock used to pace the simulation engine (ms)
    sim_duration: float = 2200.0
    # True when running against real Cerebras — used to drop the artificial
    # streaming delays so the live demo feels as fast as Cerebras actually is.
    live: bool = False
    # Global multiplier on the simulation's artificial streaming delays. Kept low
    # so an offline (no-key) run still completes in a few seconds and reads as
    # "Cerebras-fast" in the demo.
    sim_pace_scale: float = 0.3

    async def run(self, ctx: AnalysisContext, client: CerebrasClient, emit: Emit) -> AgentResult:
        self.live = client.available
        await self._emit_update(emit, AgentState.running, "Analyzing…", 0.05)
        try:
            if client.available:
                result = await self._run_llm(ctx, client, emit)
            else:
                result = await self._run_sim(ctx, emit)
        except Exception as exc:  # noqa: BLE001
            await self._emit_update(emit, AgentState.error, f"Error: {exc}", 1.0)
            return AgentResult(agent=self.name, error=str(exc))
        count = result.count if result.count is not None else len(result.findings)
        await self._emit_update(
            emit, AgentState.done,
            self._done_message(result),
            1.0, findings=count, stats=result.stats,
        )
        return result

    # --- to be implemented by subclasses ---------------------------------- #
    async def _run_llm(self, ctx: AnalysisContext, client: CerebrasClient, emit: Emit) -> AgentResult:
        raise NotImplementedError

    async def _run_sim(self, ctx: AnalysisContext, emit: Emit) -> AgentResult:
        raise NotImplementedError

    def _done_message(self, result: AgentResult) -> str:
        n = len(result.findings) or len(result.refactors)
        return f"Done · {n} findings" if n else "Done"

    def _pace(self, default: float) -> float:
        """Artificial streaming delay — collapses to ~0 on live Cerebras, and is
        scaled down hard in sim so an offline run is still fast."""
        return 0.0 if self.live else default * self.sim_pace_scale

    # --- helpers ---------------------------------------------------------- #
    async def _emit_update(
        self, emit: Emit, state: AgentState, message: str, progress: float,
        *, findings: int = 0, stats: CallStats | None = None,
    ) -> None:
        data = {
            "agent": self.name.value,
            "label": self.label,
            "icon": self.icon,
            "state": state.value,
            "message": message,
            "progress": progress,
            "findings": findings,
        }
        if stats is not None:
            data.update({
                "tokens": stats.completion_tokens,
                "tokens_per_sec": stats.tokens_per_sec,
                "duration_ms": stats.duration_ms,
            })
        await emit(WSEvent(type="agent_update", data=data, ts=time.time()))

    async def _emit_finding(self, emit: Emit, finding: Finding) -> None:
        await emit(WSEvent(type="finding", data=finding.model_dump(mode="json"), ts=time.time()))

    async def _emit_refactor(self, emit: Emit, refactor: RefactorSuggestion) -> None:
        await emit(WSEvent(type="refactor", data=refactor.model_dump(mode="json"), ts=time.time()))

    async def _emit_ui_screenshot(self, emit: Emit, shot: UIScreenshot) -> None:
        await emit(WSEvent(type="ui_screenshot", data=shot.model_dump(mode="json"), ts=time.time()))

    async def _emit_ui_finding(self, emit: Emit, finding: UIFinding) -> None:
        await emit(WSEvent(type="ui_finding", data=finding.model_dump(mode="json"), ts=time.time()))

    async def _emit_message(
        self, emit: Emit, *, recipient: AgentName | None, kind: str, text: str, ref_id: str | None = None,
    ) -> None:
        from ..models import AgentMessage

        msg = AgentMessage(
            id=f"{self.name.value}-{int(time.time()*1000)%100000}",
            sender=self.name, recipient=recipient, kind=kind, text=text, ref_id=ref_id, ts=time.time(),
        )
        await emit(WSEvent(type="agent_message", data=msg.model_dump(mode="json"), ts=time.time()))
