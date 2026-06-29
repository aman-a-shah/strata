import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, GitBranch, ArrowRight, Cpu, Zap, Check, Loader2, Network } from "lucide-react";
import type {
  AgentStatus,
  ArchitectureGraph,
  CodebaseMeta,
  ContextExport,
  DimensionScore,
  Finding,
  HealthScore,
  PaceTiming,
  SpeedComparison,
} from "../lib/types";
import type { Handoff } from "../lib/store";
import HealthRing from "./HealthRing";
import SwarmGraph from "./SwarmGraph";
import { SeverityBadge } from "./primitives";
import { DIMENSION_BLURB, HEALTH_COLOR, LAYER_COLOR, fmtMs, fmtNum, fmtTps } from "../lib/format";

/* ------------------------------------------------------------------ *
 * The Overview tab — the first thing you see after kicking off an
 * analysis. It opens as a RACE: two orchestration graphs side by side
 * (Cerebras vs a measured GPU ghost) so you watch both swarms fill in,
 * Cerebras finishing in a blink while the GPU lane keeps crawling.
 * ------------------------------------------------------------------ */

const CEREBRAS = "#30A46C";
const GPU = "#E5484D";

const DIM_SKELETON = [
  ["architecture", "Architecture"],
  ["security", "Security"],
  ["bugs", "Bugs"],
  ["debt", "Tech Debt"],
  ["dependencies", "Dependencies"],
  ["maintainability", "Maintainability"],
] as const;

// The GPU runs the same swarm in parallel, just far slower — this is how much
// slower its wall-clock is than Cerebras's. Kept in sync with the backend's
// `gpu_slowdown`; the live run reads the real factor off `speed.speedup`.
const GPU_SLOWDOWN = 18;

/** Shared GPU projection clock. The GPU runs every agent in parallel (exactly
 * like Cerebras), only ~GPU_SLOWDOWN× slower, so it's still crawling long after
 * Cerebras has finished — nothing in the app waits on it. */
function useGpuGhost(
  speed: SpeedComparison | null,
  pace: PaceTiming | null,
  agentCount: number,
  startedAt: number | null,
  finishedAt: number | null,
  runStarted: boolean,
) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 200);
    return () => clearInterval(t);
  }, []);
  const slowdown = speed?.speedup && speed.speedup > 1 ? speed.speedup : GPU_SLOWDOWN;
  const gpuTps = pace?.tokens_per_sec || speed?.gpu_baseline_tps || 90;
  const ttft = pace?.ttft_ms ?? 2600;
  const calls = speed?.agent_calls ?? agentCount ?? 9;
  const totalTokens = speed?.total_tokens ?? calls * 650;
  const gpuElapsed = startedAt !== null && runStarted ? performance.now() - startedAt : 0;
  // Cerebras's wall time is exact once it finishes; while it's still running the
  // GPU is necessarily within its first ~1/slowdown of progress, so we anchor to
  // the live elapsed (frac pins to ~1/slowdown) until the real number lands.
  const cerebrasWall =
    finishedAt !== null && startedAt !== null
      ? Math.max(1, finishedAt - startedAt)
      : Math.max(gpuElapsed, 1);
  const projectedMs = cerebrasWall * slowdown;
  const frac = !runStarted ? 0 : Math.min(1, projectedMs > 0 ? gpuElapsed / projectedMs : 0);
  const ghostDone = Math.floor(frac * agentCount);
  return { gpuTps, ttft, totalTokens, projectedMs, gpuElapsed, frac, ghostDone, slowdown };
}

/** The GPU swarm: every agent runs concurrently (in parallel, like Cerebras),
 * all finishing in a tight cluster at the very end — just much later. */
function ghostAgents(
  agents: AgentStatus[],
  frac: number,
  gpuTps: number,
  runStarted: boolean,
): AgentStatus[] {
  return agents.map((a, i) => {
    if (!runStarted) return { ...a, state: "queued" as AgentStatus["state"], tokens_per_sec: 0, findings: 0 };
    // All agents are "running" the whole time; in the final 10% they complete
    // one-by-one so the parallel swarm visibly lands rather than snapping.
    const doneAt = 0.9 + (0.1 * (i + 1)) / Math.max(1, agents.length);
    const done = frac >= doneAt;
    return {
      ...a,
      state: (done ? "done" : "running") as AgentStatus["state"],
      tokens_per_sec: done ? 0 : gpuTps,
      findings: done ? a.findings : 0,
    };
  });
}

export default function OverviewPanel({
  health,
  speed,
  pace,
  meta,
  graph,
  findings,
  agents,
  handoffs,
  isLive,
  context,
  elapsed,
  startedAt,
  finishedAt,
  onJump,
}: {
  health: HealthScore | null;
  speed: SpeedComparison | null;
  pace: PaceTiming | null;
  meta: CodebaseMeta | null;
  graph: ArchitectureGraph | null;
  findings: Finding[];
  agents: AgentStatus[];
  handoffs: Handoff[];
  isLive: boolean;
  context: ContextExport | null;
  elapsed: number;
  startedAt: number | null;
  finishedAt: number | null;
  onJump: (tab: string, finding?: Finding) => void;
}) {
  const done = !!speed; // speed only exists once the run completes
  const topIssues = findings.filter((f) => f.severity === "critical" || f.severity === "high").slice(0, 5);
  const doneCount = agents.filter((a) => a.state === "done").length;

  const runStarted = agents.some((a) => a.state !== "queued");
  const ghost = useGpuGhost(speed, pace, agents.length, startedAt, finishedAt, runStarted);
  const gAgents = ghostAgents(agents, ghost.frac, ghost.gpuTps, runStarted);
  const provider = pace?.provider ?? "GPU baseline";

  return (
    <div className="divide-y divide-line-subtle">
      {/* Orchestration — two swarms, one race */}
      <div className="pb-9">
        <div className="flex items-center justify-between mb-4">
          <div className="eyebrow flex items-center gap-2">
            <Network size={13} style={{ color: CEREBRAS }} /> Orchestration — two swarms, one race
          </div>
          {done && (
            <span className="flex items-center gap-1.5 text-[12px] tabular-nums" style={{ color: CEREBRAS }}>
              {Math.round(speed!.speedup)}× faster end-to-end
              <span
                className="rounded-full border border-line-subtle px-1.5 py-px text-[10px] uppercase tracking-wide text-fg-tertiary"
                title={
                  speed!.gpu_measured
                    ? `Measured against ${provider} at ${Math.round(speed!.gpu_baseline_tps)} tok/s`
                    : "Modeled GPU baseline (set OPENROUTER_API_KEY for a live measurement)"
                }
              >
                {speed!.gpu_measured ? "measured" : "modeled"}
              </span>
            </span>
          )}
        </div>
        <div className="grid lg:grid-cols-2 gap-x-6 gap-y-7">
          <GraphColumn
            accent={CEREBRAS}
            icon={<Zap size={13} />}
            title="Cerebras · Gemma 4"
            status={
              done
                ? `done in ${fmtMs(speed!.cerebras_ms)}`
                : agents.length
                ? `analyzing… ${doneCount}/${agents.length}`
                : "starting…"
            }
            statusColor={done ? CEREBRAS : "#8A8A8E"}
          >
            <SwarmGraph agents={agents} handoffs={handoffs} live={isLive} compact />
          </GraphColumn>

          <GraphColumn
            accent={GPU}
            icon={<Cpu size={13} />}
            title={provider}
            status={
              !runStarted
                ? "queued"
                : ghost.frac >= 1
                  ? "finished"
                  : `running in parallel · ~${Math.round(ghost.slowdown)}× slower`
            }
            statusColor={GPU}
          >
            <SwarmGraph agents={gAgents} handoffs={[]} live={runStarted && ghost.frac < 1} compact />
          </GraphColumn>
        </div>
      </div>

      {/* The race — throughput & timing, side by side */}
      <div className="py-9">
        <div className="grid md:grid-cols-2 gap-4">
          <CerebrasLane done={done} speed={speed} elapsed={elapsed} agents={agents} findings={findings.length} />
          <GpuGhostLane ghost={ghost} provider={provider} />
        </div>
      </div>

      {/* Health */}
      <div className="py-9">
        <div className="eyebrow mb-4">Health score</div>
        <div className="flex items-center gap-6">
          <HealthRing score={health?.overall ?? 0} grade={health?.grade ?? "—"} pending={!health} />
          <div className="flex-1 min-w-0">
            <p className="text-[14px] text-fg leading-relaxed">
              {health?.headline || "Synthesizing a composite score across every dimension…"}
            </p>
            <div className="flex flex-wrap gap-x-5 gap-y-1.5 mt-4 text-[12.5px] text-fg-tertiary">
              {meta && <span>{meta.total_loc.toLocaleString()} LOC</span>}
              {meta && <span>{meta.file_count} files</span>}
              <span>{graph ? graph.nodes.length : "—"} modules</span>
              <span>{findings.length} findings</span>
            </div>
          </div>
        </div>
        <div className="grid sm:grid-cols-2 gap-x-8 gap-y-3.5 mt-7">
          {health
            ? health.dimensions.map((d, i) => <DimBar key={d.key} d={d} delay={i * 0.05} />)
            : DIM_SKELETON.map(([key, label]) => (
                <div key={key}>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-[12.5px] text-fg-tertiary">{label}</span>
                    <span className="text-[12.5px] text-fg-faint tabular-nums">—</span>
                  </div>
                  <div className="h-[3px] rounded-full bg-ink-elevated overflow-hidden shimmer" />
                </div>
              ))}
        </div>
      </div>

      {/* Top issues + Architecture */}
      <div className="grid lg:grid-cols-2 gap-x-12 gap-y-9 pt-9">
        <section>
          <div className="flex items-center justify-between mb-4">
            <div className="eyebrow flex items-center gap-2">
              <AlertTriangle size={13} className="text-warn" /> Top priority issues
            </div>
            <button onClick={() => onJump("security")} className="text-[12px] text-fg-tertiary hover:text-fg flex items-center gap-1 transition-colors">
              View all <ArrowRight size={12} />
            </button>
          </div>
          <div className="space-y-1 min-h-[88px]">
            {topIssues.length === 0 && (
              <div className="text-[13px] text-fg-tertiary py-4">
                {done ? "No critical or high-severity issues. 🎉" : "Scanning for critical and high-severity issues…"}
              </div>
            )}
            <AnimatePresence initial={false}>
              {topIssues.map((f) => (
                <motion.button
                  key={f.id}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.25 }}
                  onClick={() => onJump(f.agent === "vuln" ? "security" : "bugs", f)}
                  className="w-full text-left flex items-center gap-3 px-3 py-2.5 -mx-3 rounded-lg hover:bg-white/[0.02] transition-colors group"
                >
                  <SeverityBadge severity={f.severity} small />
                  <span className="text-[13px] flex-1 truncate group-hover:text-fg">{f.title}</span>
                  {f.file && (
                    <span className="font-mono text-[11px] text-fg-tertiary truncate max-w-[40%]">
                      {f.file.split("/").slice(-1)[0]}
                      {f.line_start ? `:${f.line_start}` : ""}
                    </span>
                  )}
                </motion.button>
              ))}
            </AnimatePresence>
          </div>
        </section>

        <section className="lg:border-l lg:border-line-subtle lg:pl-12">
          <div className="eyebrow flex items-center gap-2 mb-4">
            <GitBranch size={13} className="text-fg-secondary" /> Architecture
          </div>
          <p className="text-[13px] text-fg-secondary leading-relaxed">
            {graph?.summary || context?.architecture_overview || (graph ? "Mapping components and data flows…" : "Building the dependency graph…")}
          </p>
          {graph && graph.data_flows.length > 0 && (
            <div className="mt-4 space-y-1.5">
              {graph.data_flows.slice(0, 4).map((fl, i) => (
                <div key={i} className="text-[12px] font-mono text-fg-tertiary flex items-center gap-1.5">
                  <span className="text-fg-faint">→</span>
                  {fl}
                </div>
              ))}
            </div>
          )}
          {meta && meta.languages.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-5 pt-5 border-t border-line-subtle">
              {meta.languages.slice(0, 5).map((l) => (
                <span key={l.language} className="text-[11.5px] text-fg-tertiary flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-sm" style={{ background: LAYER_COLOR[l.language?.toLowerCase()] || "#56565C" }} />
                  {l.language} {l.pct.toFixed(0)}%
                </span>
              ))}
              {done && (
                <button onClick={() => onJump("architecture")} className="ml-auto text-[12px] text-fg-tertiary hover:text-fg flex items-center gap-1 transition-colors">
                  Open graph <ArrowRight size={12} />
                </button>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

/* ----------------------------- graph columns ----------------------------- */

function GraphColumn({
  accent,
  icon,
  title,
  status,
  statusColor,
  children,
}: {
  accent: string;
  icon: React.ReactNode;
  title: string;
  status: string;
  statusColor: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <span className="inline-flex items-center justify-center w-6 h-6 rounded-pill shrink-0" style={{ background: `${accent}1A`, color: accent }}>
          {icon}
        </span>
        <span className="text-[13px] font-semibold tracking-tight truncate">{title}</span>
        <span className="ml-auto text-[11.5px] tabular-nums" style={{ color: statusColor }}>
          {status}
        </span>
      </div>
      {children}
    </div>
  );
}

/* ----------------------------- race lanes ----------------------------- */

function Lane({
  accent,
  icon,
  title,
  subtitle,
  children,
}: {
  accent: string;
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="relative rounded-card border border-line-subtle bg-ink-card/40 overflow-hidden">
      <div className="p-4">
        <div className="flex items-center gap-2.5 mb-3">
          <span className="inline-flex items-center justify-center w-7 h-7 rounded-pill shrink-0" style={{ background: `${accent}1A`, color: accent }}>
            {icon}
          </span>
          <div className="min-w-0">
            <div className="text-[14px] font-semibold tracking-tight">{title}</div>
            <div className="font-mono text-[11px] text-fg-tertiary truncate">{subtitle}</div>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

function CerebrasLane({
  done,
  speed,
  elapsed,
  agents,
  findings,
}: {
  done: boolean;
  speed: SpeedComparison | null;
  elapsed: number;
  agents: AgentStatus[];
  findings: number;
}) {
  const liveTps = agents.reduce((s, a) => s + (a.state === "streaming" || a.state === "running" ? a.tokens_per_sec : 0), 0);
  const doneCount = agents.filter((a) => a.state === "done").length;
  const tps = done ? speed!.aggregate_tps : liveTps;
  const ms = done ? speed!.cerebras_ms : elapsed;
  const pct = done ? 100 : agents.length ? Math.round((doneCount / agents.length) * 100) : 6;

  return (
    <Lane accent={CEREBRAS} icon={<Zap size={14} />} title="Cerebras · Gemma 4" subtitle="WSE-3">
      <div className="flex items-end justify-between gap-3 mb-3">
        <div className="flex items-baseline gap-1">
          <span className="text-[24px] font-bold tracking-tighter tabular-nums" style={{ color: CEREBRAS }}>
            {tps > 0 ? fmtTps(tps) : "—"}
          </span>
          <span className="text-[11px] text-fg-tertiary">tok/sec</span>
        </div>
        <div className="text-right">
          <div className="text-[13px] font-semibold tabular-nums text-fg">{fmtMs(ms)}</div>
          <div className="text-[10.5px] uppercase tracking-wide text-fg-tertiary mt-0.5">{done ? "inference" : "elapsed"}</div>
        </div>
      </div>
      <div className="h-[1.5px] rounded-full bg-ink-elevated overflow-hidden mb-3">
        <motion.div className="h-full rounded-full" style={{ background: CEREBRAS }} animate={{ width: `${pct}%` }} transition={{ duration: 0.3 }} />
      </div>
      <div className="flex items-center gap-1.5 text-[12px]" style={{ color: done ? CEREBRAS : "#8A8A8E" }}>
        {done ? (
          <>
            <Check size={13} />
            <span className="font-medium">Done — {findings} findings ready</span>
          </>
        ) : (
          <>
            <Loader2 size={12} className="animate-spin" />
            <span>analyzing… {doneCount}/{agents.length} agents</span>
          </>
        )}
      </div>
    </Lane>
  );
}

/**
 * The GPU ghost lane. Driven by the shared useGpuGhost clock so it keeps
 * crawling AFTER Cerebras is done — nothing in the app waits on it.
 */
function GpuGhostLane({
  ghost,
  provider,
}: {
  ghost: ReturnType<typeof useGpuGhost>;
  provider: string;
}) {
  const { gpuTps, ttft, totalTokens, projectedMs, gpuElapsed, frac } = ghost;
  const pct = Math.max(2, Math.min(99, frac * 100));
  const tokensSoFar = Math.min(totalTokens, Math.max(0, ((gpuElapsed - ttft) / 1000) * gpuTps));
  // The GPU runs the same swarm in parallel, just ~slowdown× slower end-to-end.
  const behind = Math.round(ghost.slowdown);

  return (
    <Lane accent={GPU} icon={<Cpu size={14} />} title={provider} subtitle="gemma (GPU)">
      <div className="flex items-end justify-between gap-3 mb-3">
        <div className="flex items-baseline gap-1">
          <span className="text-[24px] font-bold tracking-tighter tabular-nums" style={{ color: GPU }}>
            {fmtTps(gpuTps)}
          </span>
          <span className="text-[11px] text-fg-tertiary">tok/sec</span>
        </div>
        <div className="text-right">
          <div className="text-[13px] font-semibold tabular-nums text-fg">
            {fmtNum(Math.round(tokensSoFar))}
            <span className="text-fg-tertiary"> / {fmtNum(Math.round(totalTokens))}</span>
          </div>
          <div className="text-[10.5px] uppercase tracking-wide text-fg-tertiary mt-0.5">tokens</div>
        </div>
      </div>
      <div className="h-[1.5px] rounded-full bg-ink-elevated overflow-hidden mb-3">
        <motion.div className="h-full rounded-full" style={{ background: GPU }} animate={{ width: `${pct}%` }} transition={{ duration: 0.3 }} />
      </div>
      <div className="flex items-center justify-between gap-2 text-[12px]">
        <span className="flex items-center gap-1.5 text-fg-tertiary">
          <Loader2 size={12} className="animate-spin" />
          still generating…
        </span>
        {behind > 1 && (
          <span className="tabular-nums" style={{ color: GPU }}>
            ~{behind}× behind · ETA {fmtMs(Math.max(0, projectedMs - gpuElapsed))}
          </span>
        )}
      </div>
    </Lane>
  );
}

function DimBar({ d, delay }: { d: DimensionScore; delay: number }) {
  const color = HEALTH_COLOR(d.score);
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[12.5px] text-fg-secondary" title={DIMENSION_BLURB[d.key]}>
          {d.label}
        </span>
        <span className="text-[12.5px] font-semibold tabular-nums" style={{ color }}>
          {d.score}
        </span>
      </div>
      <div className="h-[3px] rounded-full bg-ink-elevated overflow-hidden">
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${d.score}%` }}
          transition={{ duration: 0.8, delay, ease: [0.16, 1, 0.3, 1] }}
          className="h-full rounded-full"
          style={{ background: color }}
        />
      </div>
    </div>
  );
}
