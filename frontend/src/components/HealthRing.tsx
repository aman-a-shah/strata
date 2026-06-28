import { useCountUp } from "./primitives";
import { HEALTH_COLOR, gradeColorSoft } from "../lib/format";

export default function HealthRing({
  score,
  grade,
  size = 160,
  stroke = 3,
  pending = false,
}: {
  score: number;
  grade: string;
  size?: number;
  stroke?: number;
  pending?: boolean;
}) {
  const display = useCountUp(pending ? 0 : score, 1100);
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = pending ? 0 : display / 100;
  const color = HEALTH_COLOR(pending ? 50 : display);

  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#1A1A1E" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          style={{ transition: "stroke-dashoffset 0.3s ease, stroke 0.6s ease" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        {pending ? (
          <div className="text-fg-tertiary text-[13px] animate-pulse">scoring…</div>
        ) : (
          <>
            <div className="text-[44px] font-bold leading-none tabular-nums" style={{ color }}>
              {display}
            </div>
            <div className="flex items-center gap-1.5 mt-1.5">
              <span className="font-mono text-[10px] tracking-[0.18em] uppercase text-fg-faint">grade</span>
              <span className="font-mono text-[15px] font-medium" style={{ color: gradeColorSoft(grade) }}>
                {grade}
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
