// Hierarchical (layered) graph layout — a small Sugiyama-style engine that
// turns the dependency graph into a clean top-to-bottom flow of cards with
// orthogonal elbow connectors, like a flow-diagram editor. Static (no physics)
// so the result is calm and legible, not a jittering blob.

import type { ArchitectureGraph, GraphNode } from "./types";

export const CARD_W = 184;
export const CARD_H = 60;
export const MAX_NODES = 120;
const H_GAP = 36;
const V_GAP = 108;
const PAD = 60;

export interface LaidNode {
  id: string;
  node: GraphNode;
  x: number; // top-left
  y: number;
  cx: number; // center
  cy: number;
  rank: number;
}

export interface LaidEdge {
  id: string;
  source: string;
  target: string;
  in_cycle: boolean;
  back: boolean;
  path: string;
}

export interface Layout {
  nodes: LaidNode[];
  edges: LaidEdge[];
  width: number;
  height: number;
}

interface Opts {
  layerFilter?: string | null;
  maxNodes?: number;
}

export function layoutGraph(graph: ArchitectureGraph, opts: Opts = {}): Layout {
  const { layerFilter = null, maxNodes = MAX_NODES } = opts;

  // 1. Select visible nodes (cap large graphs by importance).
  let pool = graph.nodes.slice();
  if (pool.length > maxNodes) {
    pool = pool
      .slice()
      .sort(
        (a, b) =>
          b.metrics.fan_in + b.metrics.fan_out + b.metrics.loc / 60 -
          (a.metrics.fan_in + a.metrics.fan_out + a.metrics.loc / 60),
      )
      .slice(0, maxNodes);
  }
  const allow = new Set(pool.map((n) => n.id));
  const visible = layerFilter ? pool.filter((n) => n.layer === layerFilter) : pool;
  const vis = new Set(visible.map((n) => n.id));

  const edges = graph.edges.filter((e) => vis.has(e.source) && vis.has(e.target) && allow.has(e.source));

  const byId = new Map(visible.map((n) => [n.id, n]));
  const out = new Map<string, string[]>();
  const inc = new Map<string, string[]>();
  visible.forEach((n) => {
    out.set(n.id, []);
    inc.set(n.id, []);
  });
  edges.forEach((e) => {
    out.get(e.source)!.push(e.target);
    inc.get(e.target)!.push(e.source);
  });

  // 2. Classify back edges (those that would create cycles) via DFS, so the
  //    longest-path ranking only sees a DAG.
  const back = new Set<string>(); // "src->tgt"
  const color = new Map<string, number>(); // 0 white 1 grey 2 black
  visible.forEach((n) => color.set(n.id, 0));
  const dfs = (u: string) => {
    color.set(u, 1);
    for (const v of out.get(u) || []) {
      const c = color.get(v);
      if (c === 1) back.add(`${u}->${v}`);
      else if (c === 0) dfs(v);
    }
    color.set(u, 2);
  };
  // deterministic order: most-imported first as roots
  const roots = visible.slice().sort((a, b) => (inc.get(a.id)!.length) - (inc.get(b.id)!.length));
  roots.forEach((n) => {
    if (color.get(n.id) === 0) dfs(n.id);
  });

  const fwd = edges.filter((e) => !back.has(`${e.source}->${e.target}`));

  // 3. Longest-path rank assignment on the DAG (topological relaxation).
  const rank = new Map<string, number>();
  visible.forEach((n) => rank.set(n.id, 0));
  const indeg = new Map<string, number>();
  visible.forEach((n) => indeg.set(n.id, 0));
  fwd.forEach((e) => indeg.set(e.target, (indeg.get(e.target) || 0) + 1));
  const queue = visible.filter((n) => (indeg.get(n.id) || 0) === 0).map((n) => n.id);
  const fwdOut = new Map<string, string[]>();
  visible.forEach((n) => fwdOut.set(n.id, []));
  fwd.forEach((e) => fwdOut.get(e.source)!.push(e.target));
  const indeg2 = new Map(indeg);
  let qi = 0;
  while (qi < queue.length) {
    const u = queue[qi++];
    for (const v of fwdOut.get(u) || []) {
      rank.set(v, Math.max(rank.get(v)!, rank.get(u)! + 1));
      indeg2.set(v, indeg2.get(v)! - 1);
      if (indeg2.get(v) === 0) queue.push(v);
    }
  }

  // 4. Group into rows by rank.
  const maxRank = Math.max(0, ...[...rank.values()]);
  const rows: string[][] = Array.from({ length: maxRank + 1 }, () => []);
  visible.forEach((n) => rows[rank.get(n.id)!].push(n.id));

  // 5. Crossing reduction — barycenter sweeps using forward-edge neighbours.
  const orderIndex = new Map<string, number>();
  rows.forEach((row) => {
    row.sort((a, b) => b.length - a.length); // stable-ish initial
    row.forEach((id, i) => orderIndex.set(id, i));
  });
  const bary = (id: string, neigh: Map<string, string[]>) => {
    const ns = neigh.get(id) || [];
    if (!ns.length) return orderIndex.get(id)! ;
    return ns.reduce((s, v) => s + (orderIndex.get(v) ?? 0), 0) / ns.length;
  };
  const fwdInc = new Map<string, string[]>();
  visible.forEach((n) => fwdInc.set(n.id, []));
  fwd.forEach((e) => fwdInc.get(e.target)!.push(e.source));
  for (let pass = 0; pass < 4; pass++) {
    const down = pass % 2 === 0;
    const seq = down ? rows : rows.slice().reverse();
    for (const row of seq) {
      const neigh = down ? fwdInc : fwdOut;
      row.sort((a, b) => bary(a, neigh) - bary(b, neigh));
      row.forEach((id, i) => orderIndex.set(id, i));
    }
  }

  // 6. Coordinates — wrap very wide ranks into stacked sub-rows so the diagram
  //    stays compact and the cards remain readable (like a real flow editor).
  //    Wider rows for larger graphs keep the overall aspect ratio balanced.
  const MAX_PER_ROW = Math.max(6, Math.min(14, Math.round(Math.sqrt(visible.length) * 1.25)));
  const SUB_GAP = 26;
  const visualRows: { ids: string[]; rank: number; firstOfRank: boolean }[] = [];
  rows.forEach((row, r) => {
    if (row.length <= MAX_PER_ROW) {
      visualRows.push({ ids: row, rank: r, firstOfRank: true });
    } else {
      const lines = Math.ceil(row.length / MAX_PER_ROW);
      const per = Math.ceil(row.length / lines);
      for (let i = 0, first = true; i < row.length; i += per, first = false) {
        visualRows.push({ ids: row.slice(i, i + per), rank: r, firstOfRank: first });
      }
    }
  });

  const rowWidth = (ids: string[]) => ids.length * CARD_W + (ids.length - 1) * H_GAP;
  const maxW = Math.max(1, ...visualRows.map((vr) => rowWidth(vr.ids)));
  const laid: LaidNode[] = [];
  let y = PAD;
  visualRows.forEach((vr, idx) => {
    if (idx > 0) y += CARD_H + (vr.firstOfRank ? V_GAP : SUB_GAP);
    const w = rowWidth(vr.ids);
    let x = PAD + (maxW - w) / 2;
    vr.ids.forEach((id) => {
      laid.push({ id, node: byId.get(id)!, x, y, cx: x + CARD_W / 2, cy: y + CARD_H / 2, rank: vr.rank });
      x += CARD_W + H_GAP;
    });
  });
  const pos = new Map(laid.map((n) => [n.id, n]));

  // 7. Edge routing.
  const laidEdges: LaidEdge[] = edges.map((e) => {
    const s = pos.get(e.source)!;
    const t = pos.get(e.target)!;
    const isBack = back.has(`${e.source}->${e.target}`) || t.rank <= s.rank;
    return {
      id: `${e.source}->${e.target}`,
      source: e.source,
      target: e.target,
      in_cycle: e.in_cycle,
      back: isBack,
      path: isBack ? backPath(s, t) : elbowPath(s.cx, s.y + CARD_H, t.cx, t.y),
    };
  });

  const width = maxW + PAD * 2;
  const height = y + CARD_H + PAD;
  return { nodes: laid, edges: laidEdges, width, height };
}

// Rounded orthogonal connector, top → bottom.
function elbowPath(sx: number, sy: number, tx: number, ty: number): string {
  if (Math.abs(sx - tx) < 1.5) return `M ${sx},${sy} L ${tx},${ty}`;
  const midY = (sy + ty) / 2;
  const dir = tx > sx ? 1 : -1;
  const r = Math.min(12, Math.abs(tx - sx) / 2, Math.abs(midY - sy), Math.abs(ty - midY));
  return [
    `M ${sx},${sy}`,
    `L ${sx},${midY - r}`,
    `Q ${sx},${midY} ${sx + dir * r},${midY}`,
    `L ${tx - dir * r},${midY}`,
    `Q ${tx},${midY} ${tx},${midY + r}`,
    `L ${tx},${ty}`,
  ].join(" ");
}

// Back edge (cycle) — a curve that bows out to the side, drawn dashed/red.
function backPath(s: LaidNode, t: LaidNode): string {
  const sx = s.x + CARD_W;
  const sy = s.cy;
  const tx = t.x + CARD_W;
  const ty = t.cy;
  const bow = Math.max(60, Math.abs(sy - ty) * 0.4) + 40;
  const mx = Math.max(sx, tx) + bow;
  return `M ${sx},${sy} C ${mx},${sy} ${mx},${ty} ${tx},${ty}`;
}
