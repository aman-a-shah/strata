import { ArrowUpRight, Boxes } from "lucide-react";
import type { DemoRepo } from "../lib/types";
import { useStore } from "../lib/store";
import GradeBadge from "./GradeBadge";

export default function DemoCard({ demo }: { demo: DemoRepo }) {
  const analyze = useStore((s) => s.analyze);
  const grade = demo.expected_grade;

  return (
    <button
      onClick={() => analyze({ source: "demo", demo_id: demo.id })}
      className="group text-left fade-card p-5 flex flex-col"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-ink-elevated border border-line flex items-center justify-center text-fg-secondary group-hover:text-fg transition-colors">
            <Boxes size={17} />
          </div>
          <div>
            <div className="text-[15px] font-semibold flex items-center gap-1.5">
              {demo.name}
              <ArrowUpRight size={14} className="text-fg-tertiary group-hover:text-fg group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
            </div>
            <div className="text-[12px] text-fg-tertiary">{demo.language}</div>
          </div>
        </div>
        <div title={`Expected grade ${grade}`}>
          <GradeBadge grade={grade} label={false} />
        </div>
      </div>
      <p className="text-[13px] text-fg-secondary mt-3.5 leading-relaxed line-clamp-3">{demo.tagline}</p>
      <div className="flex flex-wrap gap-1.5 mt-auto pt-4">
        {demo.highlights.slice(0, 2).map((h, i) => (
          <span key={i} className="text-[11px] text-fg-tertiary bg-ink-elevated border border-line-subtle rounded-pill px-2 py-0.5">
            {h}
          </span>
        ))}
      </div>
    </button>
  );
}
