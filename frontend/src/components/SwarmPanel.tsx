import { useMemo } from "react";
import { motion } from "framer-motion";
import { Compass, ShieldCheck, Zap, Gauge, Boxes } from "lucide-react";
import type { AgentMessage, AgentStatus, AnalysisPlan, PaceTiming, SpeedComparison } from "../lib/types";
import type { Handoff, VerifySummary } from "../lib/store";
import SwarmGraph from "./SwarmGraph";
import AgentFeed from "./AgentFeed";
import { fmtMs, fmtTps } from "../lib/format";

export default function SwarmPanel({
  agents,
  handoffs,
  plan,
  messages,
  verify,
  speed,
  pace,
  isLive,
}: {
  agents: AgentStatus[];
  handoffs: Handoff[];
  plan: AnalysisPlan | null;
  messages: AgentMessage[];
  verify: VerifySummary | null;
  speed: SpeedComparison | null;
  pace: PaceTiming | null;
  isLive: boolean;
}) {
  // Live aggregate throughput = summed rate of every agent currently generating.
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

  // Projected GPU wall-time for this exact workload, from the measured pace car.
  const gpuProjection = (() => {
    if (!speed || !pace || pace.tokens_per_sec <= 0) return null;
    const gpuMs = (speed.total_tokens / pace.tokens_per_sec) * 1000 + pace.ttft_ms * speed.agent_calls;
    const mult = speed.cerebras_ms > 0 ? gpuMs / speed.cerebras_ms : 0;
    return { gpuMs, mult };
  })();

  return (
    <div className="space-y-6">
      {/* aggregate throughput HUD — the headline number */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-line-subtle rounded-card overflow-hidden border border-line-subtle">
        <Hud
          icon={<Zap size={14} />}
          value={fmtTps(aggregate)}
          unit="tok/s"
          label={isLive ? `aggregate · ${activeCount} agents live` : "peak aggregate throughput"}
          accent="#30A46C"
        />
        <Hud
          icon={<Gauge size={14} />}
          value={speed ? fmtMs(speed.ttft_ms) : "—"}
          unit=""
          label="time to first token"
          accent="#7AA2F7"
        />
        <Hud
          icon={<Boxes size={14} />}
          value={`${doneCount}/${agents.length}`}
          unit=""
          label="agents complete"
          accent="#E0AF68"
        />
        <Hud
          icon={<Zap size={14} />}
          value={
            speed && (pace?.tokens_per_sec || speed.gpu_baseline_tps)
              ? `${Math.round(speed.cerebras_tps / (pace?.tokens_per_sec || speed.gpu_baseline_tps))}×`
              : "—"
          }
          unit=""
          label="per-stream vs GPU"
          accent="#E6E6EA"
        />
      </div>

      {/* measured GPU pace → projected wall-time for this exact workload */}
      {gpuProjection && speed && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5 rounded-card border border-line-subtle bg-ink-card/30 px-4 py-3 text-[12.5px]">
          <span className="flex items-center gap-2">
            <Zap size={13} style={{ color: "#30A46C" }} />
            <span className="text-fg-secondary">Cerebras</span>
            <span className="font-semibold tabular-nums" style={{ color: "#30A46C" }}>{fmtMs(speed.cerebras_ms)}</span>
          </span>
          <span className="flex items-center gap-2">
            <span className="text-fg-secondary">{pace?.simulated ? "GPU (modeled)" : pace?.provider}</span>
            <span className="font-semibold tabular-nums" style={{ color: "#E5484D" }}>{fmtMs(gpuProjection.gpuMs)}</span>
            <span className="text-fg-tertiary">· {fmtTps(pace?.tokens_per_sec ?? 0)} tok/s · {fmtMs(pace?.ttft_ms ?? 0)} TTFT</span>
          </span>
          <span className="ml-auto rounded-pill px-2 py-0.5 text-[12px] font-bold tabular-nums" style={{ color: "#0A0A0A", background: "#30A46C" }}>
            {Math.round(gpuProjection.mult)}× faster
          </span>
          <span className="w-full text-[11px] text-fg-faint">
            9 agents in parallel on Cerebras vs the same calls sequentially on one GPU stream.
          </span>
        </div>
      )}

      {/* Supervisor plan */}
      {plan?.summary && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          className="rounded-card border border-line-subtle bg-ink-card/40 p-4"
        >
          <div className="flex items-center gap-2 mb-1.5">
            <Compass size={14} className="text-fg-secondary" />
            <span className="eyebrow">Supervisor plan</span>
          </div>
          <p className="text-[13px] text-fg-secondary leading-relaxed">{plan.summary}</p>
          {plan.hotspots.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 mt-3">
              <span className="text-[11px] text-fg-tertiary mr-0.5">Hotspots:</span>
              {plan.hotspots.map((h) => (
                <span
                  key={h}
                  className="font-mono text-[11px] rounded-md px-2 py-0.5 bg-ink-elevated/70 border border-line-subtle text-fg-tertiary"
                >
                  {h}
                </span>
              ))}
            </div>
          )}
        </motion.div>
      )}

      {/* graph + feed */}
      <div className="grid lg:grid-cols-[1fr_minmax(300px,360px)] gap-5 items-start">
        <div className="rounded-card border border-line-subtle bg-ink-surface/40 p-3 sm:p-4">
          <div className="flex items-center justify-between mb-1">
            <span className="eyebrow">Orchestration graph</span>
            <span className="text-[11px] text-fg-tertiary">
              {isLive ? "live handoffs" : "supervisor → specialists → verifier → synthesis"}
            </span>
          </div>
          <SwarmGraph agents={agents} handoffs={handoffs} live={isLive} />
        </div>

        <div className="space-y-4">
          {verify && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-card border border-line-subtle bg-ink-card/40 p-4"
            >
              <div className="flex items-center gap-2 mb-2.5">
                <ShieldCheck size={14} className="text-fg-secondary" />
                <span className="eyebrow">Verifier cross-check</span>
              </div>
              <div className="grid grid-cols-3 gap-2 mb-2.5">
                <Verdict n={verify.confirmed} label="confirmed" color="#30A46C" />
                <Verdict n={verify.downgraded} label="downgraded" color="#E0B015" />
                <Verdict n={verify.dropped} label="dropped" color="#E5484D" />
              </div>
              {verify.summary && <p className="text-[12px] text-fg-tertiary leading-relaxed">{verify.summary}</p>}
            </motion.div>
          )}
          <AgentFeed messages={messages} live={isLive} />
        </div>
      </div>
    </div>
  );
}

function Hud({
  icon,
  value,
  unit,
  label,
  accent,
}: {
  icon: React.ReactNode;
  value: string;
  unit: string;
  label: string;
  accent: string;
}) {
  return (
    <div className="bg-ink-card px-4 py-3.5">
      <div className="flex items-center gap-1.5 mb-1" style={{ color: accent }}>
        {icon}
      </div>
      <div className="flex items-baseline gap-1">
        <span className="text-[22px] font-bold tracking-tight tabular-nums" style={{ color: accent }}>
          {value}
        </span>
        {unit && <span className="text-[11px] text-fg-tertiary">{unit}</span>}
      </div>
      <div className="text-[11px] text-fg-tertiary mt-0.5">{label}</div>
    </div>
  );
}

function Verdict({ n, label, color }: { n: number; label: string; color: string }) {
  return (
    <div className="rounded-lg border border-line-subtle bg-ink-card/50 px-2 py-2 text-center">
      <div className="text-[18px] font-bold tabular-nums" style={{ color }}>
        {n}
      </div>
      <div className="text-[10px] text-fg-tertiary">{label}</div>
    </div>
  );
}
