import { create } from "zustand";
import { startAnalysis, startFix, type AnalyzeSpec } from "./api";
import type {
  AgentMessage,
  AgentStatus,
  AnalysisPlan,
  ArchitectureGraph,
  CodebaseMeta,
  Finding,
  Fix,
  FixResult,
  HealthDelta,
  HealthScore,
  InterfaceReport,
  PaceTiming,
  RefactorSuggestion,
  SpeedComparison,
  UIFinding,
  UIRecording,
  UIScreenshot,
  WSEvent,
} from "./types";

export type FixPhase = "idle" | "running" | "done";

export type Phase = "idle" | "connecting" | "analyzing" | "complete" | "error";

export interface Handoff {
  from: string;
  to: string;
  label: string;
  ts: number;
}

export interface VerifySummary {
  summary: string;
  confirmed: number;
  downgraded: number;
  dropped: number;
}

const AGENT_ORDER = [
  "supervisor", "mapper", "bughunter", "vuln", "debt", "ux", "refactor", "verifier", "exporter",
];

interface StoreState {
  phase: Phase;
  engine: "cerebras" | "simulation" | null;
  meta: CodebaseMeta | null;
  agents: AgentStatus[];
  findings: Finding[];
  refactors: RefactorSuggestion[];
  graph: ArchitectureGraph | null;
  health: HealthScore | null;
  speed: SpeedComparison | null;
  reportId: string | null;
  context: import("./types").ContextExport | null;
  debt: import("./types").DebtItem[];
  dependencies: import("./types").DependencyRisk[];
  ui: InterfaceReport | null;
  plan: AnalysisPlan | null;
  messages: AgentMessage[];
  handoffs: Handoff[];
  verify: VerifySummary | null;
  pace: PaceTiming | null;
  logs: { msg: string; ts: number }[];
  ingestion: { message: string; pct: number } | null;
  error: string | null;
  startedAt: number | null;
  finishedAt: number | null;
  conn: { close: () => void } | null;

  // --- Fix engine ---
  fixPhase: FixPhase;
  fixes: Fix[];
  fixResult: FixResult | null;
  healthDelta: HealthDelta | null;
  fixConn: { close: () => void } | null;

  analyze: (spec: AnalyzeSpec) => void;
  runFix: () => void;
  reset: () => void;
}

const blankAgent = (agent: string, label: string, icon: string): AgentStatus => ({
  agent: agent as any,
  label,
  icon,
  state: "queued",
  message: "Queued",
  progress: 0,
  findings: 0,
  tokens: 0,
  tokens_per_sec: 0,
  duration_ms: 0,
});

// The full swarm roster (label + icon mirror the backend's _AGENT_META). Seeded
// the instant "Analyze" is clicked so the orchestration map shows every agent
// (queued) immediately — instead of an empty map while the repo is fetched and
// parsed, which can take tens of seconds for a large repo.
const ROSTER: [string, string, string][] = [
  ["supervisor", "Supervisor", "compass"],
  ["mapper", "MapperAgent", "map"],
  ["bughunter", "BugHunter", "bug"],
  ["vuln", "VulnAgent", "shield"],
  ["debt", "DebtAgent", "layers"],
  ["ux", "UXAgent", "monitor"],
  ["refactor", "RefactorAgent", "scissors"],
  ["verifier", "Verifier", "shield-check"],
  ["exporter", "ContextExporter", "package"],
];
const initialAgents = (): AgentStatus[] => ROSTER.map(([a, l, i]) => blankAgent(a, l, i));

export const useStore = create<StoreState>((set, get) => ({
  phase: "idle",
  engine: null,
  meta: null,
  agents: [],
  findings: [],
  refactors: [],
  graph: null,
  health: null,
  speed: null,
  reportId: null,
  context: null,
  debt: [],
  dependencies: [],
  ui: null,
  plan: null,
  messages: [],
  handoffs: [],
  verify: null,
  pace: null,
  logs: [],
  ingestion: null,
  error: null,
  startedAt: null,
  finishedAt: null,
  conn: null,
  fixPhase: "idle",
  fixes: [],
  fixResult: null,
  healthDelta: null,
  fixConn: null,

  reset: () => {
    get().conn?.close();
    get().fixConn?.close();
    set({
      phase: "idle",
      meta: null,
      agents: [],
      findings: [],
      refactors: [],
      graph: null,
      health: null,
      speed: null,
      reportId: null,
      context: null,
      debt: [],
      dependencies: [],
      ui: null,
      plan: null,
      messages: [],
      handoffs: [],
      verify: null,
      pace: null,
      logs: [],
      ingestion: null,
      error: null,
      startedAt: null,
      finishedAt: null,
      conn: null,
      fixPhase: "idle",
      fixes: [],
      fixResult: null,
      healthDelta: null,
      fixConn: null,
    });
  },

  analyze: (spec) => {
    get().conn?.close();
    get().fixConn?.close();
    set({
      phase: "connecting",
      meta: null,
      agents: initialAgents(),
      findings: [],
      refactors: [],
      graph: null,
      health: null,
      speed: null,
      reportId: null,
      context: null,
      debt: [],
      dependencies: [],
      ui: null,
      plan: null,
      messages: [],
      handoffs: [],
      verify: null,
      pace: null,
      logs: [],
      ingestion: null,
      error: null,
      startedAt: performance.now(),
      finishedAt: null,
      fixPhase: "idle",
      fixes: [],
      fixResult: null,
      healthDelta: null,
      fixConn: null,
    });

    const conn = startAnalysis(spec, (ev: WSEvent) => handleEvent(set, get, ev));
    set({ conn });
  },

  runFix: () => {
    const { reportId, fixPhase } = get();
    if (!reportId || fixPhase === "running") return;
    get().fixConn?.close();
    set({ fixPhase: "running", fixes: [], fixResult: null, healthDelta: null });
    const fixConn = startFix(reportId, (ev: WSEvent) => handleFixEvent(set, get, ev));
    set({ fixConn });
  },
}));

function upsertFix(get: () => StoreState, fix: Fix): Fix[] {
  const existing = get().fixes;
  const i = existing.findIndex((f) => f.id === fix.id);
  if (i === -1) return [...existing, fix];
  const copy = existing.slice();
  copy[i] = fix;
  return copy;
}

function handleFixEvent(
  set: (partial: Partial<StoreState>) => void,
  get: () => StoreState,
  ev: WSEvent,
) {
  switch (ev.type) {
    case "fix_started":
      set({ fixPhase: "running", fixes: [] });
      break;
    case "fix_proposed":
    case "fix_applied":
    case "fix_verified":
    case "fix_failed":
      set({ fixes: upsertFix(get, ev.data as Fix) });
      break;
    case "health_delta":
      set({ healthDelta: ev.data as HealthDelta });
      break;
    case "fix_complete":
      set({ fixResult: ev.data as FixResult, fixes: (ev.data as FixResult).fixes, fixPhase: "done" });
      break;
    case "error":
      set({ fixPhase: "done" });
      break;
  }
}

function handleEvent(
  set: (partial: Partial<StoreState>) => void,
  get: () => StoreState,
  ev: WSEvent,
) {
  switch (ev.type) {
    case "analysis_started": {
      const agents: AgentStatus[] = (ev.data.agents || []).map((a: any) =>
        blankAgent(a.agent, a.label, a.icon),
      );
      // ensure exporter ordering
      agents.sort((a, b) => AGENT_ORDER.indexOf(a.agent) - AGENT_ORDER.indexOf(b.agent));
      set({
        phase: "analyzing",
        meta: ev.data.meta,
        engine: ev.data.engine,
        agents,
        reportId: ev.data.id,
      });
      break;
    }
    case "ingestion":
      set({ ingestion: { message: ev.data.message, pct: ev.data.pct } });
      pushLog(set, get, ev.data.message, ev.ts);
      break;
    case "log":
      pushLog(set, get, ev.data.message, ev.ts);
      break;
    case "agent_update": {
      const agents = get().agents.map((a) =>
        a.agent === ev.data.agent
          ? {
              ...a,
              state: ev.data.state,
              message: ev.data.message,
              progress: ev.data.progress ?? a.progress,
              findings: ev.data.findings ?? a.findings,
              tokens: ev.data.tokens ?? a.tokens,
              tokens_per_sec: ev.data.tokens_per_sec ?? a.tokens_per_sec,
              duration_ms: ev.data.duration_ms ?? a.duration_ms,
            }
          : a,
      );
      set({ agents });
      break;
    }
    case "finding": {
      const f = ev.data as Finding;
      const existing = get().findings;
      if (existing.some((x) => x.id === f.id)) break;
      set({ findings: [...existing, f] });
      break;
    }
    case "refactor": {
      const r = ev.data as RefactorSuggestion;
      const existing = get().refactors;
      if (existing.some((x) => x.id === r.id)) break;
      set({ refactors: [...existing, r] });
      break;
    }
    case "graph":
      set({ graph: ev.data as ArchitectureGraph });
      break;
    case "plan":
      set({ plan: ev.data as AnalysisPlan });
      break;
    case "agent_message": {
      const m = ev.data as AgentMessage;
      const existing = get().messages;
      if (m.id && existing.some((x) => x.id === m.id)) break;
      set({ messages: [...existing, m] });
      break;
    }
    case "handoff": {
      const h: Handoff = { from: ev.data.from, to: ev.data.to, label: ev.data.label, ts: ev.ts };
      set({ handoffs: [...get().handoffs, h].slice(-40) });
      break;
    }
    case "verify":
      set({
        verify: {
          summary: ev.data.summary || "",
          confirmed: ev.data.confirmed || 0,
          downgraded: ev.data.downgraded || 0,
          dropped: ev.data.dropped || 0,
        },
      });
      break;
    case "pace":
      set({ pace: ev.data as PaceTiming });
      break;
    case "ui_recording": {
      const rec = ev.data as UIRecording;
      const cur = get().ui;
      const base: InterfaceReport = cur ?? {
        has_interface: true,
        framework: null,
        capture_method: "live",
        served_url: null,
        score: 0,
        grade: "",
        summary: "",
        screenshots: [],
        finding_count: 0,
      };
      set({ ui: { ...base, recording: rec } });
      break;
    }
    case "ui_screenshot": {
      const shot = ev.data as UIScreenshot;
      const cur = get().ui;
      const base: InterfaceReport = cur ?? {
        has_interface: true,
        framework: null,
        capture_method: "live",
        served_url: null,
        score: 0,
        grade: "",
        summary: "",
        screenshots: [],
        finding_count: 0,
      };
      if (base.screenshots.some((s) => s.id === shot.id)) break;
      set({ ui: { ...base, screenshots: [...base.screenshots, { ...shot, findings: shot.findings || [] }] } });
      break;
    }
    case "ui_finding": {
      const f = ev.data as UIFinding;
      const cur = get().ui;
      if (!cur) break;
      const screenshots = cur.screenshots.map((s) =>
        s.id === f.screenshot_id && !s.findings.some((x) => x.id === f.id)
          ? { ...s, findings: [...s.findings, f] }
          : s,
      );
      const finding_count = screenshots.reduce((n, s) => n + s.findings.length, 0);
      set({ ui: { ...cur, screenshots, finding_count } });
      break;
    }
    case "ui":
      set({ ui: ev.data as InterfaceReport });
      break;
    case "health":
      set({ health: ev.data as HealthScore });
      break;
    case "speed":
      set({ speed: ev.data as SpeedComparison });
      break;
    case "analysis_complete": {
      const report = ev.data;
      set({
        phase: "complete",
        meta: report.meta,
        health: report.health,
        graph: report.graph,
        findings: report.findings,
        refactors: report.refactors,
        debt: report.debt,
        dependencies: report.dependencies,
        ui: report.ui,
        context: report.context,
        agents: report.agents,
        speed: report.speed,
        plan: report.plan ?? get().plan,
        messages: report.messages?.length ? report.messages : get().messages,
        reportId: report.id,
        finishedAt: performance.now(),
      });
      // Auto-fix: as soon as the swarm finishes, kick off the fix+re-verify run
      // so the Fix tab already shows fixes — no extra click required.
      if (report.findings?.some((f: Finding) => f.file && f.line_start != null && f.verified !== false)) {
        get().runFix();
      }
      break;
    }
    case "error":
      set({ phase: "error", error: ev.data.message, finishedAt: performance.now() });
      break;
  }
}

function pushLog(
  set: (partial: Partial<StoreState>) => void,
  get: () => StoreState,
  msg: string,
  ts: number,
) {
  if (!msg) return;
  set({ logs: [...get().logs, { msg, ts }].slice(-40) });
}
