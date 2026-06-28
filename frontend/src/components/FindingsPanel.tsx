import { useMemo, useState } from "react";
import { ShieldCheck } from "lucide-react";
import type { Finding, Severity } from "../lib/types";
import FindingCard from "./FindingCard";
import { EmptyState } from "./primitives";
import { SEVERITY_META, SEVERITY_ORDER } from "../lib/format";

export default function FindingsPanel({
  findings,
  title,
  emptyHint,
}: {
  findings: Finding[];
  title: string;
  emptyHint: string;
}) {
  const [filter, setFilter] = useState<Severity | "all">("all");

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: findings.length };
    for (const s of SEVERITY_ORDER) c[s] = 0;
    findings.forEach((f) => (c[f.severity] = (c[f.severity] || 0) + 1));
    return c;
  }, [findings]);

  const shown = useMemo(
    () =>
      (filter === "all" ? findings : findings.filter((f) => f.severity === filter)).slice().sort(
        (a, b) => sevWeight(b.severity) - sevWeight(a.severity),
      ),
    [findings, filter],
  );

  if (findings.length === 0) {
    return <EmptyState icon={<ShieldCheck size={30} />} title={`No ${title.toLowerCase()} found`} sub={emptyHint} />;
  }

  return (
    <div>
      <div className="flex items-center gap-1.5 mb-4 flex-wrap">
        <FilterChip label="All" count={counts.all} active={filter === "all"} onClick={() => setFilter("all")} />
        {SEVERITY_ORDER.filter((s) => counts[s] > 0).map((s) => (
          <FilterChip
            key={s}
            label={SEVERITY_META[s].label}
            count={counts[s]}
            color={SEVERITY_META[s].color}
            active={filter === s}
            onClick={() => setFilter(s)}
          />
        ))}
      </div>
      <div className="border-t border-line-subtle">
        {shown.map((f, i) => (
          <FindingCard key={f.id} finding={f} index={i} />
        ))}
      </div>
    </div>
  );
}

function FilterChip({
  label,
  count,
  color,
  active,
  onClick,
}: {
  label: string;
  count: number;
  color?: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-pill text-[12.5px] font-medium border transition-all ${
        active ? "bg-ink-hover border-line-strong text-fg" : "border-line-subtle text-fg-tertiary hover:text-fg-secondary hover:border-line"
      }`}
    >
      {color && <span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} />}
      {label}
      <span className="tabular-nums text-fg-tertiary">{count}</span>
    </button>
  );
}

function sevWeight(s: Severity) {
  return { critical: 40, high: 20, medium: 8, low: 3, info: 1 }[s];
}
