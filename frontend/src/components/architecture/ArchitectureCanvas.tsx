import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ReactFlow, Background, BackgroundVariant, MiniMap,
  useNodesState, useEdgesState, useReactFlow,
  getNodesBounds, getViewportForBounds,
  MarkerType, Position, type Node, type Edge, type NodeMouseHandler,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { toPng } from "html-to-image";
import { Maximize2, Minus, Plus, Download, RotateCcw } from "lucide-react";
import type { ArchitectureGraph, GraphNode } from "../../lib/types";
import {
  type LayoutMode, type ColorMode,
  seedPositions, loadPositions, savePositions, clearPositions,
  selectPool, indexGraph, blastRadius, nodeColor, NODE_W, NODE_H,
} from "../../lib/graphView";
import { LAYER_COLOR } from "../../lib/format";
import ModuleNode, { type ModuleNodeData } from "./ModuleNode";

const nodeTypes = { module: ModuleNode };

export interface CanvasProps {
  graph: ArchitectureGraph;
  reportId: string;
  mode: LayoutMode;
  colorMode: ColorMode;
  layerFilter: string | null;
  search: string;
  onlyCycles: boolean;
  trace: boolean;
  selectedId: string | null;
  onSelect: (n: GraphNode | null) => void;
}

// Outer wrapper remounts the flow when the layout mode (or report) changes so
// positions re-seed from storage and the viewport re-fits cleanly.
export default function ArchitectureCanvas(props: CanvasProps) {
  return <CanvasFlow key={`${props.reportId}:${props.mode}`} {...props} />;
}

function CanvasFlow({
  graph, reportId, mode, colorMode, layerFilter, search, onlyCycles, trace, selectedId, onSelect,
}: CanvasProps) {
  const rf = useReactFlow();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);

  const idx = useMemo(() => indexGraph(graph), [graph]);
  const pool = useMemo(() => selectPool(graph), [graph]);

  // ── base nodes (positions only — decoration applied at render) ──────────────
  const buildNodes = useCallback((): Node[] => {
    const saved = loadPositions(reportId, mode);
    const seeded = seedPositions(graph, mode);
    return pool.map((n) => {
      const p = saved?.[n.id] ?? seeded.get(n.id) ?? { x: 0, y: 0 };
      return {
        id: n.id,
        type: "module",
        position: p,
        data: {} as ModuleNodeData, // filled in `display`
        // store the domain node so drag/persist + decoration can find it
        sourcePosition: Position.Bottom,
        targetPosition: Position.Top,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, reportId, mode, pool]);

  const [nodes, setNodes, onNodesChange] = useNodesState(buildNodes());

  const baseEdges = useMemo<Edge[]>(() => {
    const visible = new Set(pool.map((n) => n.id));
    return graph.edges
      .filter((e) => visible.has(e.source) && visible.has(e.target))
      .map((e) => ({
        id: `${e.source}->${e.target}`,
        source: e.source,
        target: e.target,
        data: { inCycle: e.in_cycle },
      }));
  }, [graph, pool]);
  const [edges, setEdges] = useEdgesState(baseEdges);
  useEffect(() => setEdges(baseEdges), [baseEdges, setEdges]);

  const byId = useMemo(() => new Map(pool.map((n) => [n.id, n])), [pool]);

  // ── decoration: derive what the user sees from focus / search / trace ───────
  const focusId = selectedId ?? hovered;
  const q = search.trim().toLowerCase();

  const { visibleSet, traceMap, hitSet } = useMemo(() => {
    const hit = new Set<string>();
    if (q) for (const n of pool) if (n.label.toLowerCase().includes(q) || n.path.toLowerCase().includes(q)) hit.add(n.id);

    const tmap = new Map<string, "up" | "down">();
    let vis: Set<string> | null = null;
    if (selectedId && trace) {
      const { upstream, downstream } = blastRadius(idx, selectedId);
      upstream.forEach((id) => tmap.set(id, "up"));
      downstream.forEach((id) => tmap.set(id, "down"));
      vis = new Set<string>([selectedId, ...upstream, ...downstream]);
    } else if (focusId) {
      vis = new Set<string>([focusId, ...(idx.undirected.get(focusId) ?? [])]);
    }
    return { visibleSet: vis, traceMap: tmap, hitSet: hit };
  }, [q, pool, selectedId, trace, focusId, idx]);

  const layerHidden = useCallback(
    (n: GraphNode) => (layerFilter && n.layer !== layerFilter) || (onlyCycles && !idx.cycleNodes.has(n.id)),
    [layerFilter, onlyCycles, idx],
  );

  const display = useMemo<Node[]>(() => {
    return nodes.map((rn) => {
      const node = byId.get(rn.id);
      if (!node) return rn;
      const hidden = layerHidden(node);
      const accent = nodeColor(node, colorMode, idx.maxChurn);
      const isHit = q ? hitSet.has(node.id) : true;
      let dimmed = false;
      if (q) dimmed = !isHit;
      else if (visibleSet) dimmed = !visibleSet.has(node.id);
      const data: ModuleNodeData = {
        node,
        accent,
        layerColor: LAYER_COLOR[node.layer] || "#7C7C85",
        dimmed,
        trace: traceMap.get(node.id) ?? null,
        searchHit: q ? hitSet.has(node.id) : false,
        picked: node.id === selectedId,
      };
      return { ...rn, hidden, data };
    });
  }, [nodes, byId, layerHidden, colorMode, idx, q, hitSet, visibleSet, traceMap, selectedId]);

  const displayEdges = useMemo<Edge[]>(() => {
    return edges.map((e) => {
      const s = byId.get(e.source);
      const t = byId.get(e.target);
      const hidden = !s || !t || layerHidden(s) || layerHidden(t);
      const inCycle = (e.data as { inCycle?: boolean } | undefined)?.inCycle;
      const active =
        (focusId != null && (e.source === focusId || e.target === focusId)) ||
        (visibleSet != null && visibleSet.has(e.source) && visibleSet.has(e.target));
      const dim = visibleSet != null && !active;
      const color = inCycle ? "#E5484D" : active ? "#6E6E78" : "#2E2E34";
      return {
        ...e,
        hidden,
        type: mode === "layered" ? "smoothstep" : "default",
        animated: active && !dim,
        style: {
          stroke: color,
          strokeWidth: active ? 0.99 : 0.66,
          strokeOpacity: dim ? 0.1 : inCycle ? 0.85 : 0.7,
          strokeDasharray: inCycle ? "5 4" : undefined,
          transition: "stroke 0.15s, stroke-opacity 0.15s",
        },
        markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color },
      };
    });
  }, [edges, byId, layerHidden, focusId, visibleSet, mode]);

  // ── interaction ─────────────────────────────────────────────────────────────
  const onNodeClick: NodeMouseHandler = useCallback(
    (_, n) => {
      const node = byId.get(n.id);
      onSelect(node && node.id === selectedId ? null : node ?? null);
    },
    [byId, onSelect, selectedId],
  );

  const persist = useCallback(() => {
    const map: Record<string, { x: number; y: number }> = {};
    rf.getNodes().forEach((n) => (map[n.id] = { x: n.position.x, y: n.position.y }));
    savePositions(reportId, mode, map);
  }, [rf, reportId, mode]);

  const resetLayout = useCallback(() => {
    clearPositions(reportId, mode);
    setNodes(buildNodes());
    requestAnimationFrame(() => rf.fitView({ padding: 0.18, duration: 450 }));
  }, [reportId, mode, setNodes, buildNodes, rf]);

  const [exporting, setExporting] = useState(false);
  const exportPng = useCallback(async () => {
    const vp = wrapRef.current?.querySelector<HTMLElement>(".react-flow__viewport");
    if (!vp) return;
    setExporting(true);
    try {
      const bounds = getNodesBounds(rf.getNodes().filter((n) => !n.hidden));
      const W = 2200, H = 1400, pad = 0.12;
      const t = getViewportForBounds(bounds, W, H, 0.4, 2, pad);
      const url = await toPng(vp, {
        backgroundColor: "#0A0A0A",
        width: W,
        height: H,
        pixelRatio: 1.5,
        style: { width: `${W}px`, height: `${H}px`, transform: `translate(${t.x}px,${t.y}px) scale(${t.zoom})` },
      });
      const a = document.createElement("a");
      a.download = `strata-architecture-${mode}.png`;
      a.href = url;
      a.click();
    } finally {
      setExporting(false);
    }
  }, [rf, mode]);

  // keep a live zoom readout for the control cluster
  const onMove = useCallback(() => setZoom(rf.getZoom()), [rf]);

  return (
    <div ref={wrapRef} className="absolute inset-0">
      <ReactFlow
        nodes={display}
        edges={displayEdges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onNodeClick={onNodeClick}
        onNodeDragStop={persist}
        onNodeMouseEnter={(_, n) => setHovered(n.id)}
        onNodeMouseLeave={() => setHovered(null)}
        onPaneClick={() => onSelect(null)}
        onMove={onMove}
        onInit={(i) => setZoom(i.getZoom())}
        minZoom={0.12}
        maxZoom={2.4}
        fitView
        fitViewOptions={{ padding: 0.18, maxZoom: 1.05 }}
        proOptions={{ hideAttribution: true }}
        nodesConnectable={false}
        elementsSelectable
        className="strata-flow"
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="rgba(255,255,255,0.06)" />
        <MiniMap
          pannable
          zoomable
          className="!bg-ink-surface !border !border-line-subtle rounded-lg overflow-hidden hidden sm:block"
          style={{ width: 168, height: 112 }}
          maskColor="rgba(10,10,10,0.6)"
          nodeStrokeWidth={0}
          nodeColor={(n) => {
            const node = byId.get(n.id);
            return node ? nodeColor(node, colorMode, idx.maxChurn) : "#56565C";
          }}
        />
      </ReactFlow>

      {/* control cluster */}
      <div className="absolute bottom-4 left-4 flex items-center gap-1.5 z-10">
        <div className="flex items-center glass rounded-lg border border-line-subtle overflow-hidden">
          <button
            onClick={() => rf.zoomTo(Math.max(0.12, rf.getZoom() * 0.8), { duration: 160 })}
            className="w-8 h-8 flex items-center justify-center text-fg-tertiary hover:text-fg hover:bg-ink-hover transition-colors"
            title="Zoom out"
          >
            <Minus size={15} />
          </button>
          <div className="px-2 text-[11.5px] font-mono text-fg-tertiary tabular-nums w-12 text-center border-x border-line-subtle">
            {Math.round(zoom * 100)}%
          </div>
          <button
            onClick={() => rf.zoomTo(Math.min(2.4, rf.getZoom() * 1.25), { duration: 160 })}
            className="w-8 h-8 flex items-center justify-center text-fg-tertiary hover:text-fg hover:bg-ink-hover transition-colors"
            title="Zoom in"
          >
            <Plus size={15} />
          </button>
        </div>
        <button
          onClick={() => rf.fitView({ padding: 0.18, duration: 450, maxZoom: 1.05 })}
          className="glass rounded-lg border border-line-subtle h-8 px-2.5 flex items-center gap-1.5 text-[11.5px] text-fg-tertiary hover:text-fg hover:bg-ink-hover transition-colors"
          title="Fit to view"
        >
          <Maximize2 size={13} /> Fit
        </button>
        <button
          onClick={resetLayout}
          className="glass rounded-lg border border-line-subtle h-8 px-2.5 flex items-center gap-1.5 text-[11.5px] text-fg-tertiary hover:text-fg hover:bg-ink-hover transition-colors"
          title="Reset to auto-layout"
        >
          <RotateCcw size={13} /> Reset
        </button>
        <button
          onClick={exportPng}
          disabled={exporting}
          className="glass rounded-lg border border-line-subtle h-8 px-2.5 flex items-center gap-1.5 text-[11.5px] text-fg-tertiary hover:text-fg hover:bg-ink-hover transition-colors disabled:opacity-50"
          title="Export as PNG"
        >
          <Download size={13} /> {exporting ? "…" : "PNG"}
        </button>
      </div>
    </div>
  );
}

export { NODE_W, NODE_H };
