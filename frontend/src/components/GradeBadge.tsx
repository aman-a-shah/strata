import { gradeColorSoft } from "../lib/format";

/* A quiet, typographic grade lockup — a mono "GRADE" caption over a large
 * letter tinted in a desaturated grade hue. No box, no chip, no border: it
 * reads as a spec readout that belongs to the rest of the UI. */

export default function GradeBadge({
  grade,
  size = "sm",
  align = "end",
  label = true,
}: {
  grade: string;
  size?: "sm" | "lg";
  align?: "start" | "end";
  label?: boolean;
}) {
  const color = gradeColorSoft(grade);
  const lg = size === "lg";
  return (
    <div className={`flex flex-col leading-none ${align === "end" ? "items-end" : "items-start"}`}>
      {label && <span className="font-mono text-[10px] tracking-[0.22em] uppercase text-fg-faint mb-1.5">Grade</span>}
      <span className={`font-mono font-medium tabular-nums ${lg ? "text-[38px]" : "text-[25px]"}`} style={{ color }}>
        {grade}
      </span>
    </div>
  );
}
