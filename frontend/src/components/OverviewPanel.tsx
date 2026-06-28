import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, GitBranch, ArrowRight, Cpu, Activity } from "lucide-react";
import type {
  AgentStatus,
  ArchitectureGraph,
  CodebaseMeta,
  ContextExport,
  DimensionScore,
  Finding,
  HealthScore,
  SpeedComparison,
} from "../lib/types";
import HealthRing from "./HealthRing";
import SpeedPanel from "./SpeedPanel";
import { SeverityBadge } from "./primitives";
import { DIMENSION_BLURB, HEALTH_COLOR, LAYER_COLOR, fmtMs, fmtNum, fmtTps } from "../lib/format";

/* ------------------------------------------------------------------ *
 * The Overview tab. This single component renders for BOTH the live
 * (streaming) and finished states — it is never swapped for a separate
 * "live" component — so the HealthRing and dimension bars are the same
 * React instances throughout and animate exactly once, as their data
 * resolves from pending → final. (Previously a distinct live panel was
 * unmounted and replaced on completion, which re-mounted the ring and
 * made the whole view appear to "load twice".)
 * ------------------------------------------------------------------ */

const DIM_SKELETON = [
  ["architecture", "Architecture"],
  ["security", "Security"],
  ["bugs", "Bugs"],
  ["debt", "Tech Debt"],
  ["dependencies", "Dependencies"],
  ["maintainability", "Maintainability"],
] as const;

export default function OverviewPanel({
  health,
  speed,
  meta,
  graph,
  findings,
  agents,
  context,
  elapsed,
  onJump,
}: {
  health: HealthScore | null;
  speed: SpeedComparison | null;
  meta: CodebaseMeta | null;
  graph: ArchitectureGraph | null;
  findings: Finding[];
  agents: AgentStatus[];
  context: ContextExport | null;
  elapsed: number;
  onJump: (tab: string, finding?: Finding) => void;
}) {
  const done = !!speed; // speed only exists once the run completes
  const topIssues = findings.filter((f) => f.severity === "critical" || f.severity === "high").slice(0, 5);

  return (
    <div className="divide-y divide-line-subtle">
      {/* Health + Speed */}
      <div className="grid lg:grid-cols-2 gap-x-12 gap-y-9 pb-9">
        <section>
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
        </section>

        <section className="lg:border-l lg:border-line-subtle lg:pl-12">
          <div className="eyebrow mb-4">Inference speed</div>
          {speed ? <SpeedPanel speed={speed} /> : <LiveSpeed agents={agents} elapsed={elapsed} />}
        </section>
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

/* live throughput view shown until the final SpeedPanel data arrives */
function LiveSpeed({ agents, elapsed }: { agents: AgentStatus[]; elapsed: number }) {
  const liveTps = agents.reduce(
    (m, a) => Math.max(m, a.state === "streaming" || a.state === "running" ? a.tokens_per_sec : 0),
    0,
  );
  const tokens = agents.reduce((s, a) => s + (a.tokens || 0), 0);
  return (
    <div>
      <div className="grid grid-cols-3 gap-4">
        <LiveMetric icon={<Cpu size={13} />} value={liveTps > 0 ? fmtTps(liveTps) : "—"} unit="tok/sec" label="live throughput" accent="#30A46C" />
        <LiveMetric value={tokens > 0 ? fmtNum(tokens) : "—"} unit="tokens" label="generated" accent="#7AA2F7" />
        <LiveMetric icon={<Activity size={13} />} value={fmtMs(elapsed)} unit="" label="elapsed" accent="#E0AF68" />
      </div>
      <div className="mt-6 space-y-2.5">
        {agents.map((a) => (
          <div key={a.agent} className="flex items-center gap-3">
            <span className="text-[12px] text-fg-secondary w-28 shrink-0 truncate">{a.label}</span>
            <div className="h-[3px] flex-1 rounded-full bg-ink-elevated overflow-hidden">
              <motion.div
                animate={{ width: `${Math.round((a.progress || 0) * 100)}%` }}
                transition={{ duration: 0.4 }}
                className="h-full rounded-full"
                style={{ background: a.state === "done" ? "#30A46C" : "#5B5BD6" }}
              />
            </div>
            <span className="text-[11px] text-fg-tertiary w-10 text-right tabular-nums">
              {a.state === "done" ? "done" : `${Math.round((a.progress || 0) * 100)}%`}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function LiveMetric({ icon, value, unit, label, accent }: { icon?: React.ReactNode; value: string; unit: string; label: string; accent: string }) {
  return (
    <div>
      <div className="flex items-baseline gap-1">
        <span className="text-[22px] font-bold tabular-nums leading-none flex items-center gap-1.5" style={{ color: accent }}>
          {icon && <span className="text-fg-tertiary">{icon}</span>}
          {value}
        </span>
        {unit && <span className="text-[11px] text-fg-tertiary">{unit}</span>}
      </div>
      <div className="text-[11.5px] text-fg-tertiary mt-1.5">{label}</div>
    </div>
  );
}
