import { useMemo } from "react";
import { Zap } from "lucide-react";
import { useStore } from "../lib/store";
import { fmtTps } from "../lib/format";

/**
 * Always-visible nav HUD: the live Cerebras-vs-GPU throughput gap. Cerebras
 * aggregate (summed across concurrent agents) sits next to the measured GPU
 * pace, so the contrast is on screen the whole time.
 */
export default function SpeedHUD() {
  const phase = useStore((s) => s.phase);
  const agents = useStore((s) => s.agents);
  const speed = useStore((s) => s.speed);
  const pace = useStore((s) => s.pace);

  const liveAgg = useMemo(
    () =>
      agents.reduce(
        (sum, a) => sum + (a.state === "streaming" || a.state === "running" ? a.tokens_per_sec : 0),
        0,
      ),
    [agents],
  );
  const agg = phase === "complete" ? speed?.aggregate_tps ?? liveAgg : liveAgg || speed?.aggregate_tps || 0;
  const gpu = pace?.tokens_per_sec ?? speed?.gpu_baseline_tps ?? 0;
  // Honest, like-for-like multiple: one Cerebras stream vs one GPU stream.
  const perStream = useMemo(
    () => speed?.cerebras_tps || agents.reduce((m, a) => Math.max(m, a.tokens_per_sec), 0),
    [speed, agents],
  );
  const multiple = perStream > 0 && gpu > 0 ? Math.round(perStream / gpu) : 0;

  if (phase !== "analyzing" && phase !== "complete") return null;
  if (agg <= 0 && !speed) return null;

  return (
    <div
      className="hidden md:flex items-center gap-2.5 rounded-pill border border-line-subtle bg-ink-card/70 pl-2.5 pr-1 py-1"
      title="Cerebras aggregate throughput vs the measured GPU baseline"
    >
      <span className="flex items-center gap-1.5">
        <Zap size={12} style={{ color: "#30A46C" }} />
        <span className="text-[12.5px] font-semibold tabular-nums" style={{ color: "#30A46C" }}>
          {fmtTps(agg)}
        </span>
        <span className="text-[10.5px] text-fg-tertiary">tok/s</span>
      </span>
      <span className="text-fg-faint text-[11px]">vs</span>
      <span className="flex items-center gap-1">
        <span className="text-[12px] tabular-nums text-fg-tertiary">{fmtTps(gpu)}</span>
        <span className="text-[10.5px] text-fg-faint">GPU</span>
      </span>
      {multiple > 1 && (
        <span
          className="rounded-pill px-1.5 py-0.5 text-[11px] font-bold tabular-nums"
          style={{ color: "#0A0A0A", background: "#30A46C" }}
        >
          {multiple}×
        </span>
      )}
    </div>
  );
}
