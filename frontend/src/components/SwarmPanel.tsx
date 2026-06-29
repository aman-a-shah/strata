import { useMemo } from "react";
import { motion } from "framer-motion";
import { Compass, ShieldCheck } from "lucide-react";
import type { AgentMessage, AgentStatus, AnalysisPlan, PaceTiming, SpeedComparison } from "../lib/types";
import type { Handoff, VerifySummary } from "../lib/store";
import SwarmGraph from "./SwarmGraph";
import AgentFeed from "./AgentFeed";
import { fmtMs, fmtTps } from "../lib/format";

/* The Swarm tab — a single borderless surface (no nested cards). Sections are
 * separated by hairline dividers, matching the Overview tab's spec-sheet feel. */
export default function SwarmPanel({
  agents,
  handoffs,
  plan,
  messages,
  verify,
  speed,
  pace,
  isLive,
  showGraph = true,
}: {
  agents: AgentStatus[];
  handoffs: Handoff[];
  plan: AnalysisPlan | null;
  messages: AgentMessage[];
  verify: VerifySummary | null;
  speed: SpeedComparison | null;
  pace: PaceTiming | null;
  isLive: boolean;
  showGraph?: boolean;
}) {
  const liveAggregate = useMemo(
    () =>
      agents.reduce(
        (sum, a) => sum + (a.state === "streaming" || a.state === "running" ? a.tokens_per_sec : 0),
        0,
      ),
    [agents],
  );
  const aggregate = isLive ? liveAggregate : speed?.aggregate_tps ?? liveAggregate;
  const activeCount = agents.filter((a) => a.state === "streaming" || a.state === "running").length;
  const doneCount = agents.filter((a) => a.state === "done").length;
  const gpuTps = pace?.tokens_per_sec || speed?.gpu_baseline_tps || 0;
  const perStreamMult = speed && gpuTps ? Math.round(speed.cerebras_tps / gpuTps) : 0;

  return (
    <div className="divide-y divide-line-subtle">
      {/* throughput stats — borderless */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-x-8 gap-y-5 pb-7">
        <Stat
          value={fmtTps(aggregate)}
          unit="tok/s"
          label={isLive ? `aggregate · ${activeCount} live` : "peak aggregate throughput"}
          accent="#30A46C"
        />
        <Stat value={speed ? fmtMs(speed.ttft_ms) : "—"} unit="" label="time to first token" accent="#7AA2F7" />
        <Stat value={`${doneCount}/${agents.length}`} unit="" label="agents complete" accent="#E0AF68" />
        <Stat value={perStreamMult ? `${perStreamMult}×` : "—"} unit="" label="per-stream vs GPU" accent="#E6E6EA" />
      </div>

      {/* Supervisor plan */}
      {plan?.summary && (
        <div className="py-7">
          <div className="flex items-center gap-2 mb-2">
            <Compass size={14} className="text-fg-secondary" />
            <span className="eyebrow">Supervisor plan</span>
          </div>
          <p className="text-[13px] text-fg-secondary leading-relaxed max-w-[80ch]">{plan.summary}</p>
          {plan.hotspots.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 mt-3">
              <span className="text-[11px] text-fg-tertiary mr-0.5">Hotspots:</span>
              {plan.hotspots.map((h) => (
                <span key={h} className="font-mono text-[11px] rounded-md px-2 py-0.5 bg-ink-elevated/70 text-fg-tertiary">
                  {h}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Orchestration graph (hidden when the overview already shows the race graphs) */}
      {showGraph && (
        <div className="py-7">
          <div className="flex items-center justify-between mb-3">
            <span className="eyebrow">Orchestration graph</span>
            <span className="text-[11px] text-fg-tertiary">
              {isLive ? "live handoffs" : "supervisor → specialists → verifier → synthesis"}
            </span>
          </div>
          <SwarmGraph agents={agents} handoffs={handoffs} live={isLive} />
        </div>
      )}

      {/* Verifier cross-check + coordination feed */}
      <div className="grid lg:grid-cols-[1fr_minmax(300px,360px)] gap-x-12 gap-y-7 pt-7">
        <div>
          {verify ? (
            <>
              <div className="flex items-center gap-2 mb-3">
                <ShieldCheck size={14} className="text-fg-secondary" />
                <span className="eyebrow">Verifier cross-check</span>
              </div>
              <div className="grid grid-cols-3 gap-8 max-w-md mb-3">
                <Verdict n={verify.confirmed} label="confirmed" color="#30A46C" />
                <Verdict n={verify.downgraded} label="downgraded" color="#E0B015" />
                <Verdict n={verify.dropped} label="dropped" color="#E5484D" />
              </div>
              {verify.summary && <p className="text-[12.5px] text-fg-tertiary leading-relaxed max-w-[70ch]">{verify.summary}</p>}
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 mb-3">
                <ShieldCheck size={14} className="text-fg-faint" />
                <span className="eyebrow">Verifier cross-check</span>
              </div>
              <p className="text-[12.5px] text-fg-tertiary">
                {isLive ? "The Verifier reviews each finding once the specialists report…" : "No findings to cross-check."}
              </p>
            </>
          )}
        </div>

        <div>
          <div className="eyebrow mb-3">Coordination feed</div>
          <AgentFeed messages={messages} live={isLive} />
        </div>
      </div>
    </div>
  );
}

function Stat({ value, unit, label, accent }: { value: string; unit: string; label: string; accent: string }) {
  return (
    <div>
      <div className="flex items-baseline gap-1">
        <span className="text-[22px] font-bold tracking-tight tabular-nums" style={{ color: accent }}>
          {value}
        </span>
        {unit && <span className="text-[11px] text-fg-tertiary">{unit}</span>}
      </div>
      <div className="text-[11.5px] text-fg-tertiary mt-1">{label}</div>
    </div>
  );
}

function Verdict({ n, label, color }: { n: number; label: string; color: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }}>
      <div className="text-[26px] font-bold tabular-nums leading-none" style={{ color }}>
        {n}
      </div>
      <div className="text-[11px] text-fg-tertiary mt-1.5">{label}</div>
    </motion.div>
  );
}
