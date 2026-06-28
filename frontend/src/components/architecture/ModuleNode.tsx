import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  Box, Boxes, Cloud, Database, FlaskConical, LayoutGrid, Package, Server, type LucideIcon,
} from "lucide-react";
import type { GraphNode } from "../../lib/types";
import { NODE_W, NODE_H } from "../../lib/graphView";

const LAYER_ICON: Record<string, LucideIcon> = {
  frontend: LayoutGrid, backend: Server, database: Database,
  infra: Cloud, shared: Package, external: Box, test: FlaskConical,
};

export interface ModuleNodeData {
  node: GraphNode;
  accent: string; // color from the active encoding (health / layer / churn)
  layerColor: string;
  dimmed: boolean;
  trace: "up" | "down" | null; // position in the selected node's blast radius
  searchHit: boolean;
  picked: boolean; // selected
  [key: string]: unknown;
}

function ModuleNodeImpl({ data }: NodeProps) {
  const d = data as ModuleNodeData;
  const { node, accent, layerColor, dimmed, trace, searchHit, picked } = d;
  const Icon = LAYER_ICON[node.layer] || Boxes;

  // Border + ring priority: selection wins, then structural flags, then search /
  // trace context, then the plain encoded accent.
  let border = "#26262B";
  let ring = "";
  if (node.in_cycle) border = "#E5484D";
  else if (node.is_god_object) border = "#F76B15";

  if (picked) {
    border = accent;
    ring = `0 0 0 1.5px ${accent}, 0 14px 32px -10px rgba(0,0,0,0.75)`;
  } else if (searchHit) {
    border = "#FFFFFF";
    ring = "0 0 0 1.5px rgba(255,255,255,0.85)";
  } else if (trace === "up") {
    border = "#7AA2F7";
    ring = "0 0 0 1px rgba(122,162,247,0.6)";
  } else if (trace === "down") {
    border = "#9D7CD8";
    ring = "0 0 0 1px rgba(157,124,216,0.6)";
  }

  const findings = node.metrics.findings;

  return (
    <div
      style={{
        width: NODE_W,
        opacity: dimmed ? 0.22 : 1,
        transition: "opacity 0.18s ease, box-shadow 0.15s ease, border-color 0.15s ease",
      }}
    >
      <Handle type="target" position={Position.Top} className="!w-1.5 !h-1.5 !bg-line-strong !border-0 opacity-60" />
      <div
        className="group flex items-center gap-2.5 px-2.5 rounded-[11px] border bg-ink-card text-left"
        style={{
          height: NODE_H,
          borderColor: border,
          background: picked ? "#17171B" : undefined,
          boxShadow: ring || "inset 0 1px 0 rgba(255,255,255,0.04), 0 6px 16px -10px rgba(0,0,0,0.6)",
        }}
      >
        <span
          className="shrink-0 w-9 h-9 rounded-lg flex items-center justify-center border"
          style={{ color: accent, background: `${accent}16`, borderColor: `${accent}33` }}
        >
          <Icon size={16} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="block text-[10px] uppercase tracking-[0.07em] text-fg-tertiary leading-tight truncate">
              {node.layer}
            </span>
            {node.is_god_object && <span className="w-1 h-1 rounded-full" style={{ background: "#F76B15" }} />}
          </span>
          <span className="block text-[13px] font-semibold text-fg truncate leading-tight mt-0.5">{node.label}</span>
        </span>
        <span className="shrink-0 flex flex-col items-end gap-1">
          <span
            className="w-2 h-2 rounded-full"
            style={{ background: layerColor }}
            title={node.layer}
          />
          {findings > 0 && (
            <span
              className="text-[10px] font-semibold tabular-nums px-1.5 rounded-full"
              style={{ color: "#E5484D", background: "rgba(229,72,77,0.14)" }}
            >
              {findings}
            </span>
          )}
        </span>
      </div>
      <Handle type="source" position={Position.Bottom} className="!w-1.5 !h-1.5 !bg-line-strong !border-0 opacity-60" />
    </div>
  );
}

export default memo(ModuleNodeImpl);
