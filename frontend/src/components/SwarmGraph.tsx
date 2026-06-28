import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Loader2 } from "lucide-react";
import type { AgentStatus } from "../lib/types";
import type { Handoff } from "../lib/store";
import { agentIcon } from "../lib/icons";
import { fmtTps } from "../lib/format";

// Fixed DAG topology in a 1000×460 coordinate space. Nodes are absolutely
// positioned divs (so they keep a constant size); edges are an SVG overlay with
// preserveAspectRatio="none" so a (x,y) point maps to the same fraction.
const VW = 1000;
const VH = 460;

type Pos = { x: number; y: number };
const POS: Record<string, Pos> = {
  supervisor: { x: 500, y: 48 },
  mapper: { x: 130, y: 200 },
  bughunter: { x: 315, y: 200 },
  vuln: { x: 500, y: 200 },
  debt: { x: 685, y: 200 },
  ux: { x: 870, y: 200 },
  verifier: { x: 415, y: 330 },
  refactor: { x: 660, y: 330 },
  exporter: { x: 500, y: 430 },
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

export default function SwarmGraph({
  agents,
  handoffs,
  live,
}: {
  agents: AgentStatus[];
  handoffs: Handoff[];
  live: boolean;
}) {
  const byId = useMemo(() => {
    const m: Record<string, AgentStatus> = {};
    for (const a of agents) m[a.agent] = a;
    return m;
  }, [agents]);

  // A ticking clock while live so edges cool down after a handoff fires.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [live]);

  // An edge is "hot" if a handoff matching from→to fired recently.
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
    <div className="relative w-full" style={{ aspectRatio: `${VW} / ${VH}` }}>
      <svg
        className="absolute inset-0 w-full h-full"
        viewBox={`0 0 ${VW} ${VH}`}
        preserveAspectRatio="none"
        aria-hidden
      >
        {EDGES.map(([from, to]) => {
          const a = POS[from];
          const b = POS[to];
          if (!a || !b) return null;
          const { lit, hot } = edgeState(from, to);
          const stroke = hot ? "#E6E6EA" : lit ? "#5a5a64" : "#2a2a30";
          const mx = (a.x + b.x) / 2;
          const path = `M ${a.x} ${a.y + 22} C ${mx} ${a.y + 60}, ${mx} ${b.y - 60}, ${b.x} ${b.y - 22}`;
          return (
            <g key={`${from}-${to}`}>
              <path
                d={path}
                fill="none"
                stroke={stroke}
                strokeWidth={hot ? 1.21 : 0.66}
                strokeOpacity={hot ? 1 : lit ? 0.7 : 0.5}
                vectorEffect="non-scaling-stroke"
                style={{ transition: "stroke 0.25s, stroke-opacity 0.25s, stroke-width 0.25s" }}
              />
              {hot && (
                <circle r="3.4" fill="#E6E6EA" vectorEffect="non-scaling-stroke">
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
            style={{ left: `${(p.x / VW) * 100}%`, top: `${(p.y / VH) * 100}%` }}
          />
        );
      })}
    </div>
  );
}

function NodeChip({ agent, style }: { agent: AgentStatus; style: React.CSSProperties }) {
  const Icon = agentIcon(agent.icon);
  const running = agent.state === "running" || agent.state === "streaming";
  const done = agent.state === "done";
  const error = agent.state === "error";
  const lit = running || done;

  const ring =
    error ? "#E5484D" : running ? "#E6E6EA" : done ? "#30A46C" : "#2e2e34";

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.3 }}
      className="absolute -translate-x-1/2 -translate-y-1/2 z-10"
      style={style}
    >
      <div
        className="relative flex flex-col items-center gap-1 rounded-xl border bg-ink-card px-3 py-2 w-[116px] sm:w-[128px]"
        style={{
          borderColor: lit ? `${ring}66` : "#26262c",
          boxShadow: running ? `0 0 0 1px ${ring}44, 0 8px 30px -12px ${ring}` : "none",
          transition: "border-color 0.25s, box-shadow 0.25s",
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
            <Icon size={14} strokeWidth={0.83} />
          </span>
          <span className="text-[11.5px] font-medium truncate flex-1">{agent.label}</span>
          <State state={agent.state} />
        </div>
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
