// Graph-view engine for the architecture canvas. Owns everything that isn't
// rendering: which nodes are visible, where they sit for each layout mode,
// how the dependency graph is traversed (neighbours, blast radius, cycles),
// and persistence of hand-dragged positions.
//
// Positions are seeded ONCE per layout mode over the full (capped) node pool,
// then visibility is toggled with flags — so filtering never disturbs a layout
// the user has arranged by hand.

import type { ArchitectureGraph, GraphNode } from "./types";
import { CARD_W, CARD_H, MAX_NODES, layoutGraph } from "./graphLayout";

export type LayoutMode = "layered" | "grouped" | "radial" | "directory";
export type ColorMode = "health" | "layer" | "churn";

export const LAYOUT_MODES: { id: LayoutMode; label: string; hint: string }[] = [
  { id: "layered", label: "Layered", hint: "Top-down dependency flow" },
  { id: "grouped", label: "Grouped", hint: "Clustered by architectural layer" },
  { id: "directory", label: "Folders", hint: "Clustered by top-level directory" },
  { id: "radial", label: "Radial", hint: "Layers as concentric rings" },
];

export const COLOR_MODES: { id: ColorMode; label: string }[] = [
  { id: "health", label: "Health" },
  { id: "layer", label: "Layer" },
  { id: "churn", label: "Churn" },
];

export interface XY {
  x: number;
  y: number;
}

const W = CARD_W; // node width  (184)
const H = CARD_H; // node height (60)
const GAP_X = 40;
const GAP_Y = 84;

// ── Node pool ──────────────────────────────────────────────────────────────
// The visible universe: large graphs are capped to the most important nodes,
// matching the ranking the layered engine uses, so every mode shares one set.
const importance = (n: GraphNode) => n.metrics.fan_in + n.metrics.fan_out + n.metrics.loc / 60;

export function selectPool(graph: ArchitectureGraph, max = MAX_NODES): GraphNode[] {
  if (graph.nodes.length <= max) return graph.nodes.slice();
  return graph.nodes.slice().sort((a, b) => importance(b) - importance(a)).slice(0, max);
}

// ── Layout seeding ───────────────────────────────────────────────────────────
export function seedPositions(graph: ArchitectureGraph, mode: LayoutMode): Map<string, XY> {
  switch (mode) {
    case "grouped":
      return clusteredPositions(graph, (n) => n.layer || "other");
    case "directory":
      return clusteredPositions(graph, (n) => topDir(n.path));
    case "radial":
      return radialPositions(graph);
    case "layered":
    default:
      return layeredPositions(graph);
  }
}

function layeredPositions(graph: ArchitectureGraph): Map<string, XY> {
  // Reuse the Sugiyama layered engine purely for its coordinates.
  const laid = layoutGraph(graph, { layerFilter: null });
  const m = new Map<string, XY>();
  laid.nodes.forEach((n) => m.set(n.id, { x: n.x, y: n.y }));
  return m;
}

// Cluster nodes into blocks by a key (layer or directory); each block is its own
// tidy grid, blocks flow left→right and wrap to a new band when the row gets wide.
function clusteredPositions(graph: ArchitectureGraph, keyOf: (n: GraphNode) => string): Map<string, XY> {
  const pool = selectPool(graph);
  const groups = new Map<string, GraphNode[]>();
  for (const n of pool) {
    const k = keyOf(n);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(n);
  }

  const BLOCK_GAP = 96;
  const BAND_GAP = 120;
  const MAX_BAND_W = Math.max(1400, Math.ceil(Math.sqrt(pool.length)) * (W + GAP_X) * 1.6);

  const ordered = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
  const pos = new Map<string, XY>();
  let bandX = 0;
  let bandY = 0;
  let bandH = 0;

  for (const [, nodes] of ordered) {
    const cols = Math.max(1, Math.round(Math.sqrt(nodes.length * 1.3)));
    const rows = Math.ceil(nodes.length / cols);
    const blockW = cols * W + (cols - 1) * GAP_X;
    const blockH = rows * H + (rows - 1) * GAP_Y;

    if (bandX > 0 && bandX + blockW > MAX_BAND_W) {
      bandX = 0;
      bandY += bandH + BAND_GAP;
      bandH = 0;
    }
    nodes.forEach((n, i) => {
      const c = i % cols;
      const r = Math.floor(i / cols);
      pos.set(n.id, { x: bandX + c * (W + GAP_X), y: bandY + r * (H + GAP_Y) });
    });
    bandX += blockW + BLOCK_GAP;
    bandH = Math.max(bandH, blockH);
  }
  return pos;
}

// Concentric rings — innermost ring is the busiest layer (the hub), outer rings
// are progressively more peripheral layers.
function radialPositions(graph: ArchitectureGraph): Map<string, XY> {
  const pool = selectPool(graph);
  const groups = new Map<string, GraphNode[]>();
  for (const n of pool) {
    const k = n.layer || "other";
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(n);
  }
  // Innermost ring = busiest layer (the hub); peripheral layers fan outward.
  const rings = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
  const pos = new Map<string, XY>();
  const GOLDEN = 2.39996; // rotate each ring so sparse rings don't all stack at 12 o'clock
  let radius = 0;
  rings.forEach(([, nodes], ringIdx) => {
    const count = nodes.length;
    // ensure cards on a ring don't overlap: circumference must fit them
    const minR = (count * (W + GAP_X)) / (2 * Math.PI);
    radius = ringIdx === 0 ? Math.max(0, minR * 0.4) : Math.max(radius + H + 170, minR);
    const a0 = ringIdx * GOLDEN - Math.PI / 2;
    nodes.forEach((n, i) => {
      const a = count === 1 ? a0 : (i / count) * Math.PI * 2 + a0;
      pos.set(n.id, { x: Math.cos(a) * radius - W / 2, y: Math.sin(a) * radius - H / 2 });
    });
  });
  return pos;
}

function topDir(path: string): string {
  const parts = (path || "").split("/").filter(Boolean);
  if (parts.length <= 1) return "root";
  // Skip a leading repo folder if present, prefer the first meaningful segment.
  return parts.length > 2 ? parts.slice(0, 2).join("/") : parts[0];
}

// ── Graph traversal helpers ──────────────────────────────────────────────────
export interface GraphIndex {
  ids: Set<string>;
  out: Map<string, string[]>; // directed: importer → imported
  inc: Map<string, string[]>; // directed: imported → importer
  undirected: Map<string, Set<string>>;
  cycleNodes: Set<string>;
  maxChurn: number;
}

export function indexGraph(graph: ArchitectureGraph): GraphIndex {
  const ids = new Set(selectPool(graph).map((n) => n.id));
  const out = new Map<string, string[]>();
  const inc = new Map<string, string[]>();
  const undirected = new Map<string, Set<string>>();
  const ensure = (m: Map<string, Set<string>>, k: string) => (m.get(k) ?? m.set(k, new Set()).get(k)!);

  for (const e of graph.edges) {
    if (!ids.has(e.source) || !ids.has(e.target)) continue;
    (out.get(e.source) ?? out.set(e.source, []).get(e.source)!).push(e.target);
    (inc.get(e.target) ?? inc.set(e.target, []).get(e.target)!).push(e.source);
    ensure(undirected, e.source).add(e.target);
    ensure(undirected, e.target).add(e.source);
  }
  const cycleNodes = new Set<string>();
  for (const cyc of graph.cycles) for (const id of cyc) if (ids.has(id)) cycleNodes.add(id);

  let maxChurn = 1;
  for (const n of graph.nodes) if (ids.has(n.id)) maxChurn = Math.max(maxChurn, n.metrics.churn);

  return { ids, out, inc, undirected, cycleNodes, maxChurn };
}

// Directed reachability — everything this node depends on (downstream) and
// everything that depends on it (upstream). The "blast radius" of a change.
export function blastRadius(idx: GraphIndex, id: string): { upstream: Set<string>; downstream: Set<string> } {
  const walk = (start: string, edges: Map<string, string[]>) => {
    const seen = new Set<string>();
    const stack = [start];
    while (stack.length) {
      const u = stack.pop()!;
      for (const v of edges.get(u) ?? []) if (!seen.has(v)) { seen.add(v); stack.push(v); }
    }
    seen.delete(start);
    return seen;
  };
  return { downstream: walk(id, idx.out), upstream: walk(id, idx.inc) };
}

// ── Encoding ─────────────────────────────────────────────────────────────────
const HEALTH = { healthy: "#3A8E63", moderate: "#E0B015", critical: "#E5484D" } as const;
const LAYER: Record<string, string> = {
  frontend: "#7AA2F7", backend: "#9D7CD8", database: "#30A46C",
  infra: "#E0AF68", shared: "#7DCFFF", external: "#56565C", test: "#56565C",
};

export function nodeColor(node: GraphNode, mode: ColorMode, maxChurn: number): string {
  if (mode === "layer") return LAYER[node.layer] || "#7C7C85";
  if (mode === "churn") {
    const t = Math.min(1, node.metrics.churn / Math.max(1, maxChurn));
    // cool (low) → hot (high)
    if (t > 0.66) return "#E5484D";
    if (t > 0.33) return "#F76B15";
    if (t > 0.12) return "#E0B015";
    return "#3A8E63";
  }
  return HEALTH[node.health] || "#7C7C85";
}

// ── Position persistence ─────────────────────────────────────────────────────
const KEY = (reportId: string, mode: LayoutMode) => `strata:graphpos:${reportId}:${mode}`;

export function loadPositions(reportId: string, mode: LayoutMode): Record<string, XY> | null {
  if (!reportId) return null;
  try {
    const raw = localStorage.getItem(KEY(reportId, mode));
    return raw ? (JSON.parse(raw) as Record<string, XY>) : null;
  } catch {
    return null;
  }
}

export function savePositions(reportId: string, mode: LayoutMode, pos: Record<string, XY>) {
  if (!reportId) return;
  try {
    localStorage.setItem(KEY(reportId, mode), JSON.stringify(pos));
  } catch {
    /* quota — ignore */
  }
}

export function clearPositions(reportId: string, mode: LayoutMode) {
  if (!reportId) return;
  try {
    localStorage.removeItem(KEY(reportId, mode));
  } catch {
    /* ignore */
  }
}

export { W as NODE_W, H as NODE_H };
