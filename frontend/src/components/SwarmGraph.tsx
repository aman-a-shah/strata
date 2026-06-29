import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Loader2 } from "lucide-react";
import type { AgentStatus } from "../lib/types";
import type { Handoff } from "../lib/store";
import { agentIcon } from "../lib/icons";
import { fmtTps } from "../lib/format";

// Node CENTERS as fractions of the drawing area. Edges are drawn from the
// MEASURED card rectangles (see below), so the lines always meet the cards no
// matter how they reflow — no coordinate-system drift between SVG and DOM.
const VW = 1000;
const VH = 520;

type Pos = { x: number; y: number };
const POS: Record<string, Pos> = {
  supervisor: { x: 500, y: 70 },
  mapper: { x: 150, y: 215 },
  bughunter: { x: 325, y: 215 },
  vuln: { x: 500, y: 215 },
  debt: { x: 675, y: 215 },
  ux: { x: 850, y: 215 },
  verifier: { x: 420, y: 365 },
  refactor: { x: 660, y: 365 },
  exporter: { x: 500, y: 470 },
};

const EDGES: [string, string][] = [
  ["supervisor", "mapper"],
  ["supervisor", "bughunter"],
  ["supervisor", "vuln"],
  ["supervisor", "debt"],
  ["supervisor", "ux"],
  ["bughunter", "verifier"],
  ["vuln", "verifier"],
  ["debt", "verifier"],
  ["verifier", "refactor"],
  ["verifier", "exporter"],
  ["refactor", "exporter"],
  ["mapper", "exporter"],
  ["ux", "exporter"],
];

const HOT_MS = 1600;

type Rect = { cx: number; cy: number; w: number; h: number };

/** Point where the ray from a rectangle's center toward (tx,ty) crosses its border. */
function borderPoint(r: Rect, tx: number, ty: number): { x: number; y: number } {
  const dx = tx - r.cx;
  const dy = ty - r.cy;
  if (dx === 0 && dy === 0) return { x: r.cx, y: r.cy };
  const hw = r.w / 2 + 1; // +1 so the line tucks just under the border, no gap
  const hh = r.h / 2 + 1;
  const sx = dx !== 0 ? hw / Math.abs(dx) : Infinity;
  const sy = dy !== 0 ? hh / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  return { x: r.cx + dx * s, y: r.cy + dy * s };
}

export default function SwarmGraph({
  agents,
  handoffs,
  live,
  compact = false,
}: {
  agents: AgentStatus[];
  handoffs: Handoff[];
  live: boolean;
  compact?: boolean;
}) {
  const byId = useMemo(() => {
    const m: Record<string, AgentStatus> = {};
    for (const a of agents) m[a.agent] = a;
    return m;
  }, [agents]);

  const containerRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [rects, setRects] = useState<Record<string, Rect>>({});
  const [size, setSize] = useState({ w: VW, h: VH });
  // The width at which the node cards sit at their natural size without
  // overlapping. Below it we scale every card down (proportionally to the
  // container) so the whole map always fits — no horizontal scroll, no clipped
  // nodes — and above it cards stay full size.
  const NATURAL = compact ? 520 : 760;
  const [scale, setScale] = useState(1);

  // Pass 1: track the container size and derive the card scale from its width.
  useLayoutEffect(() => {
    const measureSize = () => {
      const cont = containerRef.current;
      if (!cont) return;
      const cb = cont.getBoundingClientRect();
      setSize({ w: cb.width, h: cb.height });
      setScale(Math.max(0.5, Math.min(1, cb.width / NATURAL)));
    };
    measureSize();
    const ro = new ResizeObserver(measureSize);
    if (containerRef.current) ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, [NATURAL]);

  // Pass 2: measure the real (already-scaled) card rectangles so edges can be
  // drawn border-to-border. Runs after the scale/size are committed.
  useLayoutEffect(() => {
    const cont = containerRef.current;
    if (!cont) return;
    const cb = cont.getBoundingClientRect();
    const next: Record<string, Rect> = {};
    for (const id of Object.keys(POS)) {
      const el = nodeRefs.current[id];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      next[id] = {
        cx: r.left - cb.left + r.width / 2,
        cy: r.top - cb.top + r.height / 2,
        w: r.width,
        h: r.height,
      };
    }
    setRects(next);
  }, [agents.length, scale, size.w, size.h]);

  // A ticking clock while live so edges cool down after a handoff fires.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [live]);

  const hotEdges = useMemo(() => {
    const hot = new Set<string>();
    for (const h of handoffs) {
      const ageMs = now - h.ts * 1000;
      if (ageMs >= 0 && ageMs < HOT_MS) hot.add(`${h.from}->${h.to}`);
    }
    return hot;
  }, [handoffs, now]);

  const edgeState = (from: string, to: string) => {
    const s = byId[from]?.state;
    const t = byId[to]?.state;
    const sActive = s === "done" || s === "running" || s === "streaming";
    const tActive = t === "running" || t === "streaming" || t === "done";
    return { lit: sActive && (tActive || s === "done"), hot: hotEdges.has(`${from}->${to}`) };
  };

  return (
    <div className="w-full py-1">
      <div
        ref={containerRef}
        className="relative mx-auto"
        style={{ width: "100%", maxWidth: compact ? 620 : 780, aspectRatio: `${VW} / ${VH}` }}
      >
        <svg className="absolute inset-0 w-full h-full" viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="none" aria-hidden>
          {EDGES.map(([from, to]) => {
            const a = rects[from];
            const b = rects[to];
            if (!a || !b) return null;
            const { lit, hot } = edgeState(from, to);
            const stroke = hot ? "#E6E6EA" : lit ? "#5a5a64" : "#2a2a30";
            // Border-to-border: start at the source card's edge, end at the target's.
            const p0 = borderPoint(a, b.cx, b.cy);
            const p1 = borderPoint(b, a.cx, a.cy);
            const my = (p0.y + p1.y) / 2;
            const path = `M ${p0.x} ${p0.y} C ${p0.x} ${my}, ${p1.x} ${my}, ${p1.x} ${p1.y}`;
            return (
              <g key={`${from}-${to}`}>
                <path
                  d={path}
                  fill="none"
                  stroke={stroke}
                  strokeWidth={hot ? 1.6 : 1}
                  strokeOpacity={hot ? 1 : lit ? 0.7 : 0.5}
                  vectorEffect="non-scaling-stroke"
                  style={{ transition: "stroke 0.25s, stroke-opacity 0.25s, stroke-width 0.25s" }}
                />
                {hot && (
                  <circle r="3.2" fill="#E6E6EA" vectorEffect="non-scaling-stroke">
                    <animateMotion dur="0.9s" repeatCount="indefinite" path={path} />
                  </circle>
                )}
              </g>
            );
          })}
        </svg>

        {/* nodes */}
        {Object.entries(POS).map(([id, p]) => {
          const a = byId[id];
          if (!a) return null;
          return (
            <NodeChip
              key={id}
              agent={a}
              compact={compact}
              scale={scale}
              nodeRef={(el) => (nodeRefs.current[id] = el)}
              style={{ left: `${(p.x / VW) * 100}%`, top: `${(p.y / VH) * 100}%` }}
            />
          );
        })}
      </div>
    </div>
  );
}

function NodeChip({
  agent,
  style,
  nodeRef,
  compact = false,
  scale = 1,
}: {
  agent: AgentStatus;
  style: React.CSSProperties;
  nodeRef: (el: HTMLDivElement | null) => void;
  compact?: boolean;
  scale?: number;
}) {
  const Icon = agentIcon(agent.icon);
  const running = agent.state === "running" || agent.state === "streaming";
  const done = agent.state === "done";
  const error = agent.state === "error";
  const lit = running || done;

  const ring = error ? "#E5484D" : running ? "#E6E6EA" : done ? "#30A46C" : "#2e2e34";

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.3 }}
      className="absolute -translate-x-1/2 -translate-y-1/2 z-10"
      style={style}
    >
      <div
        ref={nodeRef}
        className={`relative flex flex-col items-center gap-1 rounded-xl border bg-ink-card ${
          compact ? "px-2 py-1.5 w-[78px] sm:w-[88px]" : "px-3 py-2 w-[116px] sm:w-[128px]"
        }`}
        style={{
          borderColor: lit ? `${ring}66` : "#26262c",
          boxShadow: running ? `0 0 0 1px ${ring}44, 0 8px 30px -12px ${ring}` : "none",
          transition: "border-color 0.25s, box-shadow 0.25s",
          // Scale the whole card down on narrow containers so the map fits with
          // no scroll; positions are percentage-based, so cards stay aligned.
          transform: `scale(${scale})`,
          transformOrigin: "center center",
        }}
      >
        {running && (
          <motion.span
            className="absolute inset-0 rounded-xl"
            style={{ border: `1px solid ${ring}` }}
            animate={{ opacity: [0.5, 0.1, 0.5] }}
            transition={{ duration: 1.4, repeat: Infinity }}
          />
        )}
        <div className="flex items-center gap-1.5 w-full">
          <span style={{ color: lit ? "#E6E6EA" : "#56565C" }}>
            <Icon size={compact ? 12 : 14} strokeWidth={0.83} />
          </span>
          <span className={`${compact ? "text-[10px]" : "text-[11.5px]"} font-medium truncate flex-1`}>{agent.label}</span>
          <State state={agent.state} />
        </div>
        {compact ? null : (
        <div className="flex items-center justify-between w-full text-[10.5px] text-fg-tertiary tabular-nums">
          <span>
            <span className="text-fg-secondary font-medium">{agent.findings}</span> found
          </span>
          <AnimatePresence>
            {running && agent.tokens_per_sec > 0 && (
              <motion.span
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="font-mono"
                style={{ color: "#E6E6EA" }}
              >
                {fmtTps(agent.tokens_per_sec)} t/s
              </motion.span>
            )}
          </AnimatePresence>
        </div>
        )}
      </div>
    </motion.div>
  );
}

function State({ state }: { state: string }) {
  if (state === "done") return <Check size={12} className="text-ok shrink-0" />;
  if (state === "error") return <span className="w-1.5 h-1.5 rounded-full bg-sev-critical shrink-0" />;
  if (state === "running" || state === "streaming")
    return <Loader2 size={11} className="animate-spin text-fg-secondary shrink-0" />;
  return <span className="w-1.5 h-1.5 rounded-full bg-fg-faint shrink-0" />;
}
