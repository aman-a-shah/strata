import { useCallback, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { Boxes, GitBranch, Search, Spline, Workflow, X } from "lucide-react";
import type { ArchitectureGraph as Graph, GraphNode } from "../lib/types";
import {
  type LayoutMode, type ColorMode, LAYOUT_MODES, COLOR_MODES, selectPool,
} from "../lib/graphView";
import { MAX_NODES } from "../lib/graphLayout";
import { LAYER_COLOR } from "../lib/format";
import ArchitectureCanvas from "./architecture/ArchitectureCanvas";
import Inspector from "./architecture/Inspector";

export default function ArchitectureView({ graph, reportId }: { graph: Graph; reportId: string }) {
  return (
    <ReactFlowProvider>
      <Shell graph={graph} reportId={reportId} />
    </ReactFlowProvider>
  );
}

function Shell({ graph, reportId }: { graph: Graph; reportId: string }) {
  const rf = useReactFlow();
  const [selected, setSelected] = useState<GraphNode | null>(null);
  const [layer, setLayer] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [mode, setMode] = useState<LayoutMode>("layered");
  const [colorMode, setColorMode] = useState<ColorMode>("health");
  const [onlyCycles, setOnlyCycles] = useState(false);
  const [trace, setTrace] = useState(false);

  const pool = useMemo(() => selectPool(graph), [graph]);
  const byId = useMemo(() => new Map(pool.map((n) => [n.id, n])), [pool]);
  const capped = graph.nodes.length > MAX_NODES;

  const center = useCallback(
    (id: string) => requestAnimationFrame(() => rf.fitView({ nodes: [{ id }], duration: 500, maxZoom: 1.15, padding: 0.6 })),
    [rf],
  );
  const pick = useCallback(
    (n: GraphNode) => {
      setSelected(n);
      center(n.id);
    },
    [center],
  );

  const onSearchEnter = useCallback(() => {
    const q = search.trim().toLowerCase();
    if (!q) return;
    const hit = pool.find((n) => n.label.toLowerCase().includes(q) || n.path.toLowerCase().includes(q));
    if (hit) pick(hit);
  }, [search, pool, pick]);

  return (
    <div className="relative left-1/2 right-1/2 -mx-[50vw] w-screen px-4 sm:px-6 lg:px-10">
      <div className="relative rounded-card border border-line-subtle overflow-hidden bg-ink-surface shadow-card flex flex-col h-[78vh] min-h-[600px]">
        {/* ambient wash so the canvas reads as a lit surface, not a flat box */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-40 glow-aurora opacity-50 z-0" />

        {/* toolbar */}
        <div className="relative z-20 flex items-center gap-2 px-3 py-2.5 border-b border-line-subtle glass flex-wrap">
          <div className="flex items-center gap-1.5 mr-auto min-w-0 overflow-x-auto no-scrollbar">
            <Chip label="All" active={layer === null} onClick={() => setLayer(null)} />
            {graph.layers.map((l) => (
              <Chip key={l} label={l} color={LAYER_COLOR[l]} active={layer === l} onClick={() => setLayer(layer === l ? null : l)} />
            ))}
          </div>

          <div className="relative shrink-0">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-fg-tertiary pointer-events-none" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && onSearchEnter()}
              placeholder="Find module…"
              className="h-8 w-36 sm:w-44 bg-ink-elevated border border-line-subtle rounded-lg pl-7 pr-6 text-[12.5px] text-fg placeholder:text-fg-tertiary outline-none focus:border-line-strong transition-colors"
            />
            {search && (
              <button onClick={() => setSearch("")} className="absolute right-1.5 top-1/2 -translate-y-1/2 text-fg-tertiary hover:text-fg">
                <X size={13} />
              </button>
            )}
          </div>

          <Toggle on={onlyCycles} onChange={setOnlyCycles} label="Cycles" color="#E5484D" icon={<Spline size={13} />} />
          <Toggle on={trace} onChange={setTrace} label="Trace" color="#7AA2F7" icon={<Workflow size={13} />} />

          <Segmented value={mode} onChange={setMode} options={LAYOUT_MODES} />
          <Segmented
            value={colorMode}
            onChange={setColorMode}
            options={COLOR_MODES}
            leading={<GitBranch size={12} className="text-fg-tertiary ml-1 mr-0.5" />}
          />
        </div>

        {/* canvas + inspector */}
        <div className="relative z-10 flex-1 flex min-h-0">
          <div className="relative flex-1 min-w-0">
            {pool.length === 0 && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center text-center px-6">
                <Boxes size={26} className="text-fg-faint mb-3" />
                <div className="text-[15px] text-fg-secondary font-medium">No module graph</div>
                <div className="text-[13px] text-fg-tertiary mt-1.5 max-w-xs">
                  This codebase didn't yield a resolvable import graph — too few source files, or an
                  unsupported language.
                </div>
              </div>
            )}
            <ArchitectureCanvas
              graph={graph}
              reportId={reportId}
              mode={mode}
              colorMode={colorMode}
              layerFilter={layer}
              search={search}
              onlyCycles={onlyCycles}
              trace={trace}
              selectedId={selected?.id ?? null}
              onSelect={setSelected}
            />
            {/* count + cap readout */}
            <div className="absolute top-3 right-3 z-10 text-[11px] font-mono text-fg-tertiary glass rounded-md px-2 py-1 border border-line-subtle pointer-events-none">
              {capped ? `top ${MAX_NODES} of ${graph.nodes.length}` : `${graph.nodes.length} nodes · ${graph.edges.length} edges`}
            </div>
          </div>

          {/* docked inspector (desktop) */}
          <div className="hidden md:flex w-[300px] xl:w-[340px] shrink-0 border-l border-line-subtle bg-ink-surface/60">
            <Inspector graph={graph} selected={selected} byId={byId} onPick={pick} onClose={() => setSelected(null)} trace={trace} />
          </div>

          {/* overlay inspector (mobile) */}
          <AnimatePresence>
            {selected && (
              <motion.div
                key="m-inspector"
                initial={{ x: "100%" }}
                animate={{ x: 0 }}
                exit={{ x: "100%" }}
                transition={{ type: "tween", duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="md:hidden absolute top-0 right-0 bottom-0 w-[88%] max-w-[360px] z-30 border-l border-line-subtle bg-ink-surface shadow-pop"
              >
                <Inspector graph={graph} selected={selected} byId={byId} onPick={pick} onClose={() => setSelected(null)} trace={trace} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

// ── toolbar primitives ────────────────────────────────────────────────────────
function Chip({ label, color, active, onClick }: { label: string; color?: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 px-2 py-1 rounded-pill text-[11.5px] font-medium border transition-all capitalize whitespace-nowrap ${
        active ? "bg-ink-hover border-line-strong text-fg" : "border-line-subtle text-fg-tertiary hover:text-fg-secondary"
      }`}
    >
      {color && <span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} />}
      {label}
    </button>
  );
}

function Toggle({
  on, onChange, label, color, icon,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  label: string;
  color?: string;
  icon?: React.ReactNode;
}) {
  return (
    <button
      onClick={() => onChange(!on)}
      className={`flex items-center gap-1.5 px-2.5 h-8 rounded-lg text-[12px] font-medium border transition-colors shrink-0 ${
        on ? "border-line-strong bg-ink-hover text-fg" : "border-line-subtle text-fg-tertiary hover:text-fg-secondary"
      }`}
      style={on && color ? { color, borderColor: `${color}55` } : undefined}
    >
      {icon}
      {label}
    </button>
  );
}

function Segmented<T extends string>({
  value, onChange, options, leading,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string; hint?: string }[];
  leading?: React.ReactNode;
}) {
  return (
    <div className="flex items-center p-0.5 rounded-lg bg-ink-elevated border border-line-subtle shrink-0">
      {leading}
      {options.map((o) => (
        <button
          key={o.id}
          onClick={() => onChange(o.id)}
          title={o.hint}
          className={`px-2.5 h-7 rounded-md text-[12px] font-medium transition-colors ${
            value === o.id ? "bg-ink-hover text-fg" : "text-fg-tertiary hover:text-fg-secondary"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
