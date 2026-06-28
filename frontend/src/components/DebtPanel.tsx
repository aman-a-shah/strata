import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronRight, Layers } from "lucide-react";
import type { DebtItem } from "../lib/types";
import { EmptyState, Tag } from "./primitives";

const debtColor = (s: number) =>
  s >= 75 ? "#E5484D" : s >= 55 ? "#F76B15" : s >= 35 ? "#E0B015" : "#3A8E63";

export default function DebtPanel({ debt }: { debt: DebtItem[] }) {
  if (debt.length === 0) {
    return <EmptyState icon={<Layers size={30} />} title="Low technical debt" sub="Files are small, cohesive, and free of duplication." />;
  }
  const totalDays = debt.reduce((s, d) => s + d.remediation_days, 0);
  const max = Math.max(...debt.map((d) => d.debt_score), 1);
  const sorted = [...debt].sort((a, b) => b.debt_score - a.debt_score);

  return (
    <div>
      <div className="flex items-center gap-8 mb-6">
        <Stat label="Hotspots" value={String(debt.length)} />
        <Stat label="Est. remediation" value={`${totalDays.toFixed(1)} eng-days`} />
        <Stat label="Worst file" value={`${Math.round(sorted[0].debt_score)}`} accent={debtColor(sorted[0].debt_score)} />
      </div>

      <div className="border-t border-line-subtle">
        {sorted.map((d, i) => (
          <DebtRow key={d.file} d={d} max={max} delay={Math.min(i * 0.02, 0.3)} />
        ))}
      </div>
    </div>
  );
}

function DebtRow({ d, max, delay }: { d: DebtItem; max: number; delay: number }) {
  const [open, setOpen] = useState(false);
  const color = debtColor(d.debt_score);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ delay }}
      className="border-b border-line-subtle"
    >
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full text-left flex items-center gap-3 px-3 -mx-3 py-3 rounded-lg hover:bg-white/[0.02] transition-colors group"
      >
        <ChevronRight size={14} className={`text-fg-tertiary shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />
        <div className="min-w-0 flex-1">
          <div className="font-mono text-[12.5px] truncate group-hover:text-fg">{d.file}</div>
          <div className="text-[11px] text-fg-tertiary mt-0.5 truncate">
            {d.loc} LOC · complexity {Math.round(d.complexity)}
            {d.classification.length > 0 ? ` · ${d.classification[0]}` : ""}
          </div>
        </div>
        <div className="hidden md:block w-20 h-[3px] rounded-full bg-ink-elevated overflow-hidden shrink-0">
          <div className="h-full rounded-full" style={{ width: `${(d.debt_score / max) * 100}%`, background: color }} />
        </div>
        <span className="text-[14px] font-semibold tabular-nums w-9 text-right shrink-0" style={{ color }}>
          {Math.round(d.debt_score)}
        </span>
        <span className="text-[12px] text-fg-tertiary tabular-nums w-16 text-right shrink-0 hidden sm:block">
          {d.remediation_days}d
        </span>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <div className="pl-8 pr-1 pb-4 pt-0.5">
              {d.summary && <p className="text-[13px] text-fg-secondary leading-relaxed mb-3.5">{d.summary}</p>}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-line-subtle rounded-lg overflow-hidden border border-line-subtle mb-3.5">
                <Cell label="Debt score" value={String(Math.round(d.debt_score))} accent={color} />
                <Cell label="Lines" value={d.loc.toLocaleString()} />
                <Cell label="Complexity" value={String(Math.round(d.complexity))} />
                <Cell label="Remediation" value={`${d.remediation_days} eng-days`} />
              </div>
              {d.classification.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {d.classification.map((c) => (
                    <Tag key={c} color={color}>{c}</Tag>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div>
      <div className="font-mono text-[10px] tracking-[0.16em] uppercase text-fg-faint mb-1">{label}</div>
      <div className="text-[18px] font-semibold tabular-nums" style={accent ? { color: accent } : undefined}>
        {value}
      </div>
    </div>
  );
}

function Cell({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className="bg-ink-card px-3.5 py-2.5">
      <div className="font-mono text-[10px] tracking-[0.16em] uppercase text-fg-faint">{label}</div>
      <div className="text-[14px] font-semibold tabular-nums mt-1" style={accent ? { color: accent } : undefined}>
        {value}
      </div>
    </div>
  );
}
