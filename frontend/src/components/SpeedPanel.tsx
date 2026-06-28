import { motion } from "framer-motion";
import { Zap } from "lucide-react";
import type { SpeedComparison } from "../lib/types";
import { fmtMs, fmtNum, fmtTps } from "../lib/format";
import { useCountUp } from "./primitives";

export default function SpeedPanel({ speed }: { speed: SpeedComparison }) {
  const tps = useCountUp(Math.round(speed.cerebras_tps));
  const speedup = useCountUp(Math.round(speed.speedup));
  const cerebrasPct = 100;
  const gpuPct = Math.max(4, Math.min(100, (speed.cerebras_ms / Math.max(speed.gpu_baseline_ms, 1)) * 100));

  return (
    <div>
      <div className="grid grid-cols-3 gap-4 mb-6">
        <Metric value={fmtTps(tps)} unit="tok/sec" label="Gemma 4 throughput" accent="#30A46C" />
        <Metric value={`${speedup}×`} unit="" label="vs GPU baseline" accent="#7AA2F7" />
        <Metric value={String(speed.agent_calls)} unit="agents" label="in parallel" accent="#E0AF68" />
      </div>

      <div className="space-y-3.5">
        <Bar
          label="Strata · Cerebras"
          time={fmtMs(speed.cerebras_ms)}
          sub="nine agents coordinate in parallel"
          pct={cerebrasPct}
          color="#30A46C"
          icon
        />
        <Bar
          label="GPU baseline"
          time={fmtMs(speed.gpu_baseline_ms)}
          sub={`sequential · ~${fmtNum(Math.round(speed.gpu_baseline_tps))} tok/sec`}
          pct={gpuPct}
          color="#E5484D"
        />
      </div>

      <div className="text-[11.5px] text-fg-tertiary mt-4 pt-4 border-t border-line-subtle leading-relaxed">
        {fmtNum(speed.total_tokens)} tokens generated across {speed.agent_calls} agent calls.
        On GPU infrastructure these would run sequentially with multi-second time-to-first-token —
        the reason multi-agent analysis is only viable at Cerebras speed.
      </div>
    </div>
  );
}

function Metric({ value, unit, label, accent }: { value: string; unit: string; label: string; accent: string }) {
  return (
    <div>
      <div className="flex items-baseline gap-1">
        <span className="text-[24px] font-bold tracking-tighter tabular-nums" style={{ color: accent }}>
          {value}
        </span>
        {unit && <span className="text-[11px] text-fg-tertiary">{unit}</span>}
      </div>
      <div className="text-[11.5px] text-fg-tertiary mt-0.5">{label}</div>
    </div>
  );
}

function Bar({ label, time, sub, pct, color, icon }: { label: string; time: string; sub: string; pct: number; color: string; icon?: boolean }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[12.5px] text-fg-secondary flex items-center gap-1.5">
          {icon && <Zap size={12} style={{ color }} />}
          {label}
        </span>
        <span className="text-[13px] font-semibold tabular-nums" style={{ color }}>
          {time}
        </span>
      </div>
      <div className="h-[4px] rounded-full bg-ink-elevated overflow-hidden">
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }}
          className="h-full rounded-full"
          style={{ background: color }}
        />
      </div>
      <div className="text-[11px] text-fg-tertiary mt-1">{sub}</div>
    </div>
  );
}
