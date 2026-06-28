import { useMemo, useState } from "react";
import { Columns2, Rows3 } from "lucide-react";
import { tokenize, TOKEN_COLOR, diffLines, type DiffRow } from "../lib/highlight";

/* ------------------------------------------------------------------ *
 * The in-product, line-aligned before/after diff — the same Linear-style
 * structural diff shown on the landing page, but computed live from a
 * refactor's before_code / after_code. Equal lines align row-for-row;
 * changed lines get a red (left) / green (right) wash and an accent
 * gutter, with per-side line numbers. A split⇄unified toggle lets you
 * read it either way.
 * ------------------------------------------------------------------ */

const RED = "#E5484D";
const GREEN = "#30A46C";

function Code({ src, language }: { src: string | null; language: string }) {
  if (src === null || src === "") return <span>&nbsp;</span>;
  return (
    <>
      {tokenize(src, language).map((tk, i) => (
        <span key={i} style={{ color: TOKEN_COLOR[tk.c] }}>
          {tk.t}
        </span>
      ))}
    </>
  );
}

function LineNo({ n }: { n: number | null }) {
  return (
    <span className="select-none shrink-0 w-9 pr-2 text-right font-mono text-[11px] text-fg-faint tabular-nums">
      {n === null ? "" : String(n).padStart(2, "0")}
    </span>
  );
}

/** One side of a split row. */
function SplitCell({ row, side, language }: { row: DiffRow; side: "left" | "right"; language: string }) {
  const code = side === "left" ? row.left : row.right;
  const no = side === "left" ? row.leftNo : row.rightNo;
  const accent = side === "left" ? RED : GREEN;
  const isChange = row.type !== "same";
  const oneSidedFiller = code === null;

  let bg = "transparent";
  let border = "transparent";
  if (oneSidedFiller) {
    // filler opposite an insertion/deletion — faint dead zone
    bg = "rgba(255,255,255,0.012)";
  } else if (isChange) {
    bg = side === "left" ? "rgba(229,72,77,0.07)" : "rgba(48,164,108,0.08)";
    border = `${accent}99`;
  }

  return (
    <div className="flex items-stretch leading-[1.55]" style={{ background: bg, borderLeft: `2px solid ${border}` }}>
      <LineNo n={no} />
      <code className="font-mono text-[12.5px] whitespace-pre pr-4 flex-1">
        <Code src={code} language={language} />
      </code>
    </div>
  );
}

function SplitColumn({ rows, side, language }: { rows: DiffRow[]; side: "left" | "right"; language: string }) {
  const removed = side === "left";
  const accent = removed ? RED : GREEN;
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2 px-4 h-9 border-b border-line-subtle">
        <span className="w-1.5 h-1.5 rounded-full" style={{ background: accent }} />
        <span className="font-mono text-[10.5px] tracking-[0.16em] uppercase text-fg-tertiary">
          {removed ? "Before · current" : "After · Strata suggests"}
        </span>
      </div>
      <div className="overflow-x-auto no-scrollbar py-2">
        {rows.map((r, idx) => (
          <SplitCell key={idx} row={r} side={side} language={language} />
        ))}
      </div>
    </div>
  );
}

/** Unified (single-column) rendering: − / + gutter, interleaved. */
function UnifiedView({ rows, language }: { rows: DiffRow[]; language: string }) {
  // Expand "change" rows into a deletion then an insertion, like a real unified diff.
  const lines: { sign: " " | "-" | "+"; text: string; no: number | null }[] = [];
  for (const r of rows) {
    if (r.type === "same") {
      lines.push({ sign: " ", text: r.left ?? "", no: r.rightNo });
    } else {
      if (r.left !== null) lines.push({ sign: "-", text: r.left, no: r.leftNo });
      if (r.right !== null) lines.push({ sign: "+", text: r.right, no: r.rightNo });
    }
  }
  return (
    <div className="overflow-x-auto no-scrollbar py-2">
      {lines.map((ln, idx) => {
        const bg =
          ln.sign === "-" ? "rgba(229,72,77,0.07)" : ln.sign === "+" ? "rgba(48,164,108,0.08)" : "transparent";
        const accent = ln.sign === "-" ? RED : ln.sign === "+" ? GREEN : "transparent";
        const signColor = ln.sign === "-" ? RED : ln.sign === "+" ? GREEN : "#56565C";
        return (
          <div
            key={idx}
            className="flex items-stretch leading-[1.55]"
            style={{ background: bg, borderLeft: `2px solid ${accent === "transparent" ? "transparent" : accent + "99"}` }}
          >
            <LineNo n={ln.no} />
            <span className="select-none shrink-0 w-4 font-mono text-[12.5px] tabular-nums" style={{ color: signColor }}>
              {ln.sign === " " ? "" : ln.sign}
            </span>
            <code className="font-mono text-[12.5px] whitespace-pre pr-4 flex-1">
              <Code src={ln.text} language={language} />
            </code>
          </div>
        );
      })}
    </div>
  );
}

export default function DiffView({
  before,
  after,
  language = "python",
  defaultMode = "split",
  showToggle = true,
}: {
  before: string;
  after: string;
  language?: string;
  defaultMode?: "split" | "unified";
  showToggle?: boolean;
}) {
  const [mode, setMode] = useState<"split" | "unified">(defaultMode);
  const rows = useMemo(() => diffLines(before, after), [before, after]);

  return (
    <div>
      {showToggle && (
        <div className="flex items-center justify-end gap-1 px-3 py-1.5 border-b border-line-subtle">
          <ModeButton active={mode === "split"} onClick={() => setMode("split")} icon={<Columns2 size={12} />} label="Split" />
          <ModeButton active={mode === "unified"} onClick={() => setMode("unified")} icon={<Rows3 size={12} />} label="Unified" />
        </div>
      )}
      {mode === "split" ? (
        <div className="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-line-subtle">
          <SplitColumn rows={rows} side="left" language={language} />
          <SplitColumn rows={rows} side="right" language={language} />
        </div>
      ) : (
        <UnifiedView rows={rows} language={language} />
      )}
    </div>
  );
}

function ModeButton({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
        active ? "text-fg bg-ink-elevated" : "text-fg-tertiary hover:text-fg-secondary"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}
