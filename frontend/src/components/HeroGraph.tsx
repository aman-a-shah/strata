import { Box, Database, LayoutGrid, Package, Server, Shield, type LucideIcon } from "lucide-react";

// A curated, static flow-diagram that mirrors the real product's architecture
// map — cards + orthogonal connectors — so the landing shows the actual
// aesthetic, not a decorative blob.

type Kind = "ok" | "warn" | "bad";
interface HNode {
  id: string;
  x: number;
  y: number;
  label: string;
  layer: string;
  kind: Kind;
  icon: LucideIcon;
  badge?: number;
}

const W = 188;
const H = 58;

const NODES: HNode[] = [
  { id: "api", x: 316, y: 16, label: "api/gateway.ts", layer: "frontend", kind: "ok", icon: LayoutGrid },
  { id: "auth", x: 120, y: 132, label: "auth.py", layer: "backend", kind: "warn", icon: Shield, badge: 2 },
  { id: "core", x: 316, y: 132, label: "core.py", layer: "backend", kind: "bad", icon: Server, badge: 6 },
  { id: "router", x: 512, y: 132, label: "router.py", layer: "backend", kind: "ok", icon: Server },
  { id: "users", x: 28, y: 248, label: "users.py", layer: "backend", kind: "ok", icon: Server },
  { id: "orders", x: 224, y: 248, label: "orders.py", layer: "backend", kind: "ok", icon: Server },
  { id: "services", x: 420, y: 248, label: "services.py", layer: "backend", kind: "bad", icon: Package, badge: 3 },
  { id: "models", x: 616, y: 248, label: "models.py", layer: "database", kind: "ok", icon: Database },
  { id: "db", x: 316, y: 364, label: "db.py", layer: "database", kind: "warn", icon: Database, badge: 1 },
];

const EDGES: [string, string, boolean?][] = [
  ["api", "auth"], ["api", "core"], ["api", "router"],
  ["auth", "users"], ["core", "orders"], ["core", "services"],
  ["router", "models"], ["orders", "db"], ["services", "db"],
  ["services", "core", true], // cycle
];

const COLOR: Record<string, string> = { frontend: "#7AA2F7", backend: "#9D7CD8", database: "#30A46C" };
const HEALTH: Record<Kind, string> = { ok: "#3A8E63", warn: "#E0B015", bad: "#E5484D" };

const VBW = 820;
const VBH = 440;

function node(id: string) {
  return NODES.find((n) => n.id === id)!;
}

function elbow(sx: number, sy: number, tx: number, ty: number) {
  if (Math.abs(sx - tx) < 1.5) return `M ${sx},${sy} L ${tx},${ty}`;
  const midY = (sy + ty) / 2;
  const dir = tx > sx ? 1 : -1;
  const r = Math.min(12, Math.abs(tx - sx) / 2, Math.abs(midY - sy));
  return `M ${sx},${sy} L ${sx},${midY - r} Q ${sx},${midY} ${sx + dir * r},${midY} L ${tx - dir * r},${midY} Q ${tx},${midY} ${tx},${midY + r} L ${tx},${ty}`;
}

function backEdge(s: HNode, t: HNode) {
  const sx = s.x + W;
  const sy = s.y + H / 2;
  const tx = t.x + W;
  const ty = t.y + H / 2;
  const mx = Math.max(sx, tx) + 70;
  return `M ${sx},${sy} C ${mx},${sy} ${mx},${ty} ${tx},${ty}`;
}

export default function HeroGraph() {
  return (
    <div className="w-full h-full flex items-center justify-center p-4">
      <svg viewBox={`0 0 ${VBW} ${VBH}`} preserveAspectRatio="xMidYMid meet" className="w-full h-full">
        <defs>
          <marker id="hero-arrow" viewBox="0 0 8 8" refX="6.5" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M1,1 L6.5,4 L1,7" fill="none" stroke="#3A3A40" strokeWidth="0.77" strokeLinecap="round" strokeLinejoin="round" />
          </marker>
          <marker id="hero-arrow-red" viewBox="0 0 8 8" refX="6.5" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M1,1 L6.5,4 L1,7" fill="none" stroke="#E5484D" strokeWidth="0.77" strokeLinecap="round" strokeLinejoin="round" />
          </marker>
        </defs>

        {EDGES.map(([from, to, isBack], i) => {
          const s = node(from);
          const t = node(to);
          const d = isBack ? backEdge(s, t) : elbow(s.x + W / 2, s.y + H, t.x + W / 2, t.y);
          return (
            <path
              key={i}
              d={d}
              fill="none"
              stroke={isBack ? "#E5484D" : "#2E2E34"}
              strokeWidth={0.72}
              strokeOpacity={isBack ? 0.55 : 0.9}
              strokeDasharray={isBack ? "5 4" : undefined}
              markerEnd={isBack ? "url(#hero-arrow-red)" : "url(#hero-arrow)"}
            />
          );
        })}

        {NODES.map((n, i) => {
          const c = COLOR[n.layer];
          const health = HEALTH[n.kind];
          return (
            <foreignObject
              key={n.id}
              x={n.x}
              y={n.y}
              width={W}
              height={H + 6}
              style={{ overflow: "visible", animation: "fade-up 0.5s cubic-bezier(0.16,1,0.3,1) both", animationDelay: `${i * 60}ms` }}
            >
              <div
                className="flex items-center gap-2.5 px-2.5 rounded-[11px] border bg-ink-card"
                style={{
                  height: H,
                  borderColor: n.kind === "bad" ? "#E5484D" : "#26262B",
                  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.05), 0 8px 20px -12px rgba(0,0,0,0.7)",
                }}
              >
                <span className="shrink-0 w-9 h-9 rounded-lg flex items-center justify-center border" style={{ color: c, background: `${c}14`, borderColor: `${c}2e` }}>
                  <n.icon size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[10px] uppercase tracking-[0.08em] text-fg-tertiary leading-tight">{n.layer}</span>
                  <span className="block text-[13px] font-semibold text-fg truncate leading-tight mt-0.5">{n.label}</span>
                </span>
                <span className="shrink-0 flex flex-col items-end gap-1">
                  <span className="w-2 h-2 rounded-full" style={{ background: health }} />
                  {n.badge && (
                    <span className="text-[10px] font-semibold tabular-nums px-1.5 rounded-full" style={{ color: "#E5484D", background: "rgba(229,72,77,0.14)" }}>
                      {n.badge}
                    </span>
                  )}
                </span>
              </div>
            </foreignObject>
          );
        })}
      </svg>
    </div>
  );
}
