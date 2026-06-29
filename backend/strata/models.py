"""Core domain models shared across ingestion, agents, analysis and export.

These Pydantic models are the single source of truth for the API contract.
The frontend mirrors them in ``frontend/src/lib/types.ts``.
"""
from __future__ import annotations

import enum
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field


# --------------------------------------------------------------------------- #
# Enums
# --------------------------------------------------------------------------- #
class Severity(str, enum.Enum):
    critical = "critical"
    high = "high"
    medium = "medium"
    low = "low"
    info = "info"

    @property
    def weight(self) -> int:
        return {"critical": 40, "high": 20, "medium": 8, "low": 3, "info": 1}[self.value]


class AgentName(str, enum.Enum):
    orchestrator = "orchestrator"
    supervisor = "supervisor"   # plans the run, assigns focus, coordinates the swarm
    mapper = "mapper"
    bughunter = "bughunter"
    vuln = "vuln"
    debt = "debt"
    refactor = "refactor"
    ux = "ux"
    verifier = "verifier"       # adversarially re-checks the swarm's findings
    exporter = "exporter"


class AgentState(str, enum.Enum):
    queued = "queued"
    running = "running"
    streaming = "streaming"
    done = "done"
    error = "error"


class Effort(str, enum.Enum):
    small = "small"   # < 2 hours
    medium = "medium"  # 2-8 hours
    large = "large"   # 1-3 days


class NodeHealth(str, enum.Enum):
    healthy = "healthy"
    moderate = "moderate"
    critical = "critical"


Layer = Literal["frontend", "backend", "database", "infra", "shared", "external", "test"]


# --------------------------------------------------------------------------- #
# Findings
# --------------------------------------------------------------------------- #
class Finding(BaseModel):
    id: str
    agent: AgentName
    category: str                      # e.g. "Hardcoded Secret", "Race Condition"
    title: str
    description: str
    severity: Severity
    file: Optional[str] = None
    line_start: Optional[int] = None
    line_end: Optional[int] = None
    code_snippet: Optional[str] = None
    suggestion: Optional[str] = None
    confidence: float = 0.8            # 0..1
    cwe: Optional[str] = None          # e.g. "CWE-798"
    cve: Optional[str] = None          # e.g. "CVE-2021-23337"
    owasp: Optional[str] = None        # e.g. "A07:2021"
    effort: Optional[Effort] = None
    impact: list[str] = Field(default_factory=list)  # ["security", "maintainability"]
    tags: list[str] = Field(default_factory=list)
    source: Literal["static", "agent"] = "agent"
    # Set by the Verifier agent during the cross-check wave.
    verified: Optional[bool] = None          # None = not yet reviewed
    verdict: Optional[str] = None            # "confirmed" | "downgraded" | "dropped"
    verify_note: Optional[str] = None        # one-line rationale from the Verifier


class RefactorSuggestion(BaseModel):
    id: str
    title: str
    file: Optional[str] = None
    language: str = "python"
    rationale: str
    before_code: str
    after_code: str
    effort: Effort
    impact: list[str] = Field(default_factory=list)
    loc_reduction: int = 0
    test_suggestion: Optional[str] = None
    related_finding_ids: list[str] = Field(default_factory=list)


# --------------------------------------------------------------------------- #
# Interface / UI analysis (screenshots → Gemma 4 vision)
# --------------------------------------------------------------------------- #
class UIRegion(BaseModel):
    """A bounding box on a screenshot, expressed as fractions (0..1) of the
    image dimensions so overlays scale to any rendered size."""
    x: float = 0.0
    y: float = 0.0
    w: float = 0.0
    h: float = 0.0


class UIFinding(BaseModel):
    id: str
    title: str
    category: str = "UX"          # "AI slop" | "Hierarchy" | "Contrast" | "Spacing" | "Copy" | "Consistency" | "Accessibility" | "Responsive"
    severity: Severity = Severity.medium
    description: str = ""
    suggestion: str = ""
    confidence: float = 0.8
    screenshot_id: Optional[str] = None
    region: Optional[UIRegion] = None


class UIScreenshot(BaseModel):
    id: str
    label: str                     # e.g. "Landing · Desktop"
    route: str = "/"
    viewport: Literal["desktop", "mobile"] = "desktop"
    width: int = 0
    height: int = 0
    data_uri: str = ""             # base64 PNG/JPEG
    findings: list[UIFinding] = Field(default_factory=list)


class UIRecording(BaseModel):
    """A short scripted interaction recording — the VIDEO modality. Captured as
    a sequence of keyframes in a headless browser, sampled and sent to Gemma 4
    as a multi-image sequence for a *temporal* critique (jank, layout shift,
    missing affordances). ``frames`` are data URIs played back as a filmstrip."""
    id: str = "recording-0"
    label: str = "Interaction recording"
    route: str = "/"
    script: list[str] = Field(default_factory=list)   # the steps performed, e.g. ["load", "scroll", "hover hero", "open nav"]
    frames: list[str] = Field(default_factory=list)    # base64 keyframes (data URIs), in order
    fps: float = 2.0
    duration_ms: float = 0.0
    summary: str = ""                                  # Gemma's temporal critique
    findings: list[UIFinding] = Field(default_factory=list)
    captured: bool = False                             # True if real frames; False = simulated


class InterfaceReport(BaseModel):
    has_interface: bool = False
    framework: Optional[str] = None         # "React (Vite)", "Next.js", "Static HTML", …
    capture_method: Literal["live", "repo-image", "simulated", "none"] = "none"
    served_url: Optional[str] = None        # the local URL captured, when live
    score: int = 0                          # 0..100, higher = cleaner UI
    grade: str = ""
    summary: str = ""
    screenshots: list[UIScreenshot] = Field(default_factory=list)
    recording: Optional[UIRecording] = None  # the VIDEO modality (interaction critique)
    finding_count: int = 0
    notes: Optional[str] = None             # why capture fell back / what happened


# --------------------------------------------------------------------------- #
# Architecture graph
# --------------------------------------------------------------------------- #
class GraphMetrics(BaseModel):
    loc: int = 0
    complexity: float = 0.0      # aggregate cyclomatic-ish complexity
    fan_in: int = 0              # number of modules importing this one
    fan_out: int = 0            # number of modules this one imports
    churn: int = 0              # commits touching this file (when available)
    owners: int = 0             # distinct contributors (when available)
    findings: int = 0           # findings located in this node


class GraphNode(BaseModel):
    id: str
    label: str
    path: str
    type: Literal["service", "module", "file", "package", "external", "group"] = "file"
    layer: Layer = "backend"
    health: NodeHealth = NodeHealth.healthy
    metrics: GraphMetrics = Field(default_factory=GraphMetrics)
    summary: Optional[str] = None
    is_god_object: bool = False
    in_cycle: bool = False


class GraphEdge(BaseModel):
    source: str
    target: str
    type: Literal["import", "call", "inherit", "route", "data"] = "import"
    weight: int = 1
    in_cycle: bool = False


class ArchitectureGraph(BaseModel):
    nodes: list[GraphNode] = Field(default_factory=list)
    edges: list[GraphEdge] = Field(default_factory=list)
    cycles: list[list[str]] = Field(default_factory=list)
    layers: list[str] = Field(default_factory=list)
    summary: Optional[str] = None
    data_flows: list[str] = Field(default_factory=list)
    # Multimodal: an architecture diagram from the repo, read via Gemma 4 vision.
    diagram_data_uri: Optional[str] = None
    diagram_name: Optional[str] = None
    diagram_insight: Optional[str] = None


# --------------------------------------------------------------------------- #
# Debt
# --------------------------------------------------------------------------- #
class DebtItem(BaseModel):
    file: str
    loc: int
    complexity: float
    debt_score: float            # 0..100, higher = worse
    classification: list[str] = Field(default_factory=list)  # ["god object", "duplicated"]
    remediation_days: float = 0.0
    summary: Optional[str] = None


# --------------------------------------------------------------------------- #
# Dependencies
# --------------------------------------------------------------------------- #
class DependencyRisk(BaseModel):
    name: str
    version: Optional[str] = None
    ecosystem: str = "pypi"      # pypi | npm | go | cargo | maven
    severity: Severity = Severity.medium
    cve: Optional[str] = None
    advisory: Optional[str] = None
    fixed_in: Optional[str] = None
    direct: bool = True


# --------------------------------------------------------------------------- #
# Health
# --------------------------------------------------------------------------- #
class DimensionScore(BaseModel):
    key: str                     # architecture | bugs | security | debt | dependencies | maintainability
    label: str
    score: int                   # 0..100
    findings: int = 0
    summary: Optional[str] = None


class HealthScore(BaseModel):
    overall: int = 0             # 0..100
    grade: str = "C"             # A..F
    dimensions: list[DimensionScore] = Field(default_factory=list)
    headline: Optional[str] = None


# --------------------------------------------------------------------------- #
# Context export
# --------------------------------------------------------------------------- #
class ContextExport(BaseModel):
    codebase_summary: str = ""
    architecture_overview: str = ""
    critical_issues: list[dict[str, Any]] = Field(default_factory=list)
    debt_heatmap: list[dict[str, Any]] = Field(default_factory=list)
    refactor_roadmap: list[dict[str, Any]] = Field(default_factory=list)
    knowledge_gaps: list[str] = Field(default_factory=list)
    onboarding_guide: str = ""
    llm_context_blob: str = ""
    # The Export deliverable: one long, self-contained Markdown remediation brief
    # to hand to any AI coding agent — explicit, no-ambiguity fix instructions for
    # every issue found. ``remediation_strategy`` is the LLM-written prioritized plan.
    remediation_report: str = ""
    remediation_strategy: str = ""


# --------------------------------------------------------------------------- #
# Codebase metadata
# --------------------------------------------------------------------------- #
class LanguageStat(BaseModel):
    language: str
    files: int
    loc: int
    pct: float = 0.0


class CodebaseMeta(BaseModel):
    id: str
    name: str
    source: Literal["github", "zip", "local", "demo"] = "github"
    url: Optional[str] = None
    description: Optional[str] = None
    total_loc: int = 0
    file_count: int = 0
    languages: list[LanguageStat] = Field(default_factory=list)
    primary_language: Optional[str] = None
    has_images: bool = False
    image_count: int = 0
    entrypoints: list[str] = Field(default_factory=list)


# --------------------------------------------------------------------------- #
# Agent status & timing
# --------------------------------------------------------------------------- #
class AgentStatus(BaseModel):
    agent: AgentName
    label: str
    icon: str
    state: AgentState = AgentState.queued
    message: str = ""
    progress: float = 0.0        # 0..1
    findings: int = 0
    tokens: int = 0
    tokens_per_sec: float = 0.0
    duration_ms: float = 0.0


class SpeedComparison(BaseModel):
    cerebras_ms: float = 0.0
    cerebras_tps: float = 0.0
    total_tokens: int = 0
    agent_calls: int = 0
    gpu_baseline_ms: float = 0.0
    gpu_baseline_tps: float = 0.0
    gpu_measured: bool = False    # True when the GPU baseline is a real measured stream (OpenRouter), not modeled
    speedup: float = 0.0
    engine: Literal["cerebras", "simulation"] = "simulation"
    model: str = "gemma-4-31b"
    ttft_ms: float = 0.0          # best observed time-to-first-token across agents
    aggregate_tps: float = 0.0    # peak summed throughput across concurrent agents
    wall_ms: float = 0.0          # total wall-clock for the whole swarm


# --------------------------------------------------------------------------- #
# Multi-agent coordination (the swarm)
# --------------------------------------------------------------------------- #
class PlanStep(BaseModel):
    agent: AgentName
    focus: str                              # what the Supervisor assigned this agent
    files: list[str] = Field(default_factory=list)


class AnalysisPlan(BaseModel):
    summary: str = ""
    hotspots: list[str] = Field(default_factory=list)   # files the swarm should prioritize
    steps: list[PlanStep] = Field(default_factory=list)


class AgentMessage(BaseModel):
    """One line of inter-agent coordination, streamed live to the message feed."""
    id: str = ""
    sender: AgentName
    recipient: Optional[AgentName] = None   # None = broadcast
    kind: Literal["plan", "handoff", "escalate", "verify", "info"] = "info"
    text: str = ""
    ref_id: Optional[str] = None            # finding/refactor this message is about
    ts: float = 0.0


# --------------------------------------------------------------------------- #
# Live GPU race (Cerebras vs a GPU provider, same prompt, side by side)
# --------------------------------------------------------------------------- #
class RaceLane(BaseModel):
    id: Literal["cerebras", "gpu"]
    provider: str                           # "Cerebras" | "OpenRouter (GPU)" | …
    model: str
    hardware: str = ""                      # "Cerebras WSE" | "NVIDIA GPU"
    ttft_ms: float = 0.0
    duration_ms: float = 0.0
    tokens: int = 0
    tokens_per_sec: float = 0.0
    done: bool = False
    simulated: bool = False
    error: Optional[str] = None


class RaceResult(BaseModel):
    prompt_label: str = ""
    lanes: list[RaceLane] = Field(default_factory=list)
    speedup: float = 0.0                    # gpu_ms / cerebras_ms
    ttft_speedup: float = 0.0


# --------------------------------------------------------------------------- #
# The Fix engine — applicable patches + a verified before→after
# --------------------------------------------------------------------------- #
class Fix(BaseModel):
    """A concrete, applicable patch for a verified finding."""
    id: str
    finding_id: Optional[str] = None
    title: str
    file: str
    language: str = "python"
    strategy: Literal["replace_span", "full_file"] = "replace_span"
    original_code: str = ""                 # exact text to replace (the anchor)
    new_code: str = ""
    explanation: str = ""
    line_start: Optional[int] = None
    line_end: Optional[int] = None
    confidence: float = 0.8
    status: Literal["proposed", "applied", "verified", "failed"] = "proposed"
    note: Optional[str] = None              # why it failed, or the verify note


class HealthDelta(BaseModel):
    before: int = 0
    after: int = 0
    grade_before: str = ""
    grade_after: str = ""
    resolved: int = 0                       # findings the fixes removed
    introduced: int = 0                     # new findings the fixes caused (regressions)


class FixResult(BaseModel):
    fixes: list[Fix] = Field(default_factory=list)
    applied: int = 0
    verified: int = 0
    failed: int = 0
    health: HealthDelta = Field(default_factory=HealthDelta)
    patch_available: bool = False
    duration_ms: float = 0.0


class PaceTiming(BaseModel):
    """Measured GPU-provider timing used to calibrate the live 'ghost' lanes."""
    provider: str = ""
    model: str = ""
    ttft_ms: float = 0.0
    tokens_per_sec: float = 0.0
    simulated: bool = True


# --------------------------------------------------------------------------- #
# Full report
# --------------------------------------------------------------------------- #
class AnalysisReport(BaseModel):
    id: str
    meta: CodebaseMeta
    health: HealthScore
    graph: ArchitectureGraph
    findings: list[Finding] = Field(default_factory=list)
    refactors: list[RefactorSuggestion] = Field(default_factory=list)
    debt: list[DebtItem] = Field(default_factory=list)
    dependencies: list[DependencyRisk] = Field(default_factory=list)
    ui: InterfaceReport = Field(default_factory=InterfaceReport)
    context: ContextExport = Field(default_factory=ContextExport)
    agents: list[AgentStatus] = Field(default_factory=list)
    speed: SpeedComparison = Field(default_factory=SpeedComparison)
    plan: AnalysisPlan = Field(default_factory=AnalysisPlan)
    messages: list[AgentMessage] = Field(default_factory=list)
    created_at: str = ""
    duration_ms: float = 0.0


# --------------------------------------------------------------------------- #
# WebSocket streaming protocol
# --------------------------------------------------------------------------- #
class WSEvent(BaseModel):
    """Envelope for every server→client streaming event."""
    type: Literal[
        "analysis_started",
        "ingestion",
        "plan",            # Supervisor's plan for the run
        "agent_update",
        "agent_message",   # one line of inter-agent coordination
        "handoff",         # an agent hands work to another (animates a graph edge)
        "finding",
        "graph",
        "health",
        "refactor",
        "verify",          # Verifier verdict summary
        "ui_screenshot",
        "ui_finding",
        "ui_recording",    # the video modality (interaction recording + critique)
        "ui",
        "speed",
        "log",
        "analysis_complete",
        "error",
        # --- live GPU race (separate /api/ws/race channel) ---
        "race_started",
        "race_token",
        "race_done",
        # --- GPU pace car (calibrates the live Cerebras-vs-GPU ghost lanes) ---
        "pace",
        # --- the Fix engine (separate /api/ws/fix channel) ---
        "fix_started",
        "fix_proposed",
        "fix_applied",
        "fix_verified",
        "fix_failed",
        "health_delta",
        "fix_complete",
    ]
    data: dict[str, Any] = Field(default_factory=dict)
    ts: float = 0.0
