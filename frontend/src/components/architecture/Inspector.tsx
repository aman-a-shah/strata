import { AlertTriangle, ArrowDownRight, ArrowUpRight, Boxes, FileWarning, X } from "lucide-react";
import type { ArchitectureGraph, GraphNode } from "../../lib/types";
import { Tag } from "../primitives";
import { LAYER_COLOR, NODE_HEALTH_COLOR } from "../../lib/format";

interface Props {
  graph: ArchitectureGraph;
  selected: GraphNode | null;
  byId: Map<string, GraphNode>;
  onPick: (n: GraphNode) => void; // select + center
  onClose: () => void;
  trace: boolean;
}

export default function Inspector({ graph, selected, byId, onPick, onClose, trace }: Props) {
  return (
    <div className="h-full flex flex-col">
      {selected ? (
        <NodeInspector graph={graph} node={selected} byId={byId} onPick={onPick} onClose={onClose} trace={trace} />
      ) : (
        <Overview graph={graph} byId={byId} onPick={onPick} />
      )}
    </div>
  );
}

function NodeInspector({
  graph, node, byId, onPick, onClose, trace,
}: {
  graph: ArchitectureGraph;
  node: GraphNode;
  byId: Map<string, GraphNode>;
  onPick: (n: GraphNode) => void;
  onClose: () => void;
  trace: boolean;
}) {
  const color = NODE_HEALTH_COLOR[node.health];
  const imports = graph.edges.filter((e) => e.source === node.id).map((e) => byId.get(e.target)).filter(Boolean) as GraphNode[];
  const importedBy = graph.edges.filter((e) => e.target === node.id).map((e) => byId.get(e.source)).filter(Boolean) as GraphNode[];

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-start justify-between gap-2 px-4 py-3.5 border-b border-line-subtle">
        <div className="min-w-0">
          <div className="text-[15px] font-semibold truncate">{node.label}</div>
          <div className="font-mono text-[11px] text-fg-tertiary truncate mt-0.5">{node.path}</div>
        </div>
        <button onClick={onClose} className="text-fg-tertiary hover:text-fg shrink-0 -mr-1" title="Close">
          <X size={16} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
        <div className="flex flex-wrap gap-1.5">
          <Tag color={LAYER_COLOR[node.layer]}>{node.layer}</Tag>
          <Tag color={color}>{node.health}</Tag>
          {node.is_god_object && <Tag color="#F76B15">god object</Tag>}
          {node.in_cycle && <Tag color="#E5484D">in cycle</Tag>}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <Metric label="Lines" value={node.metrics.loc} />
          <Metric label="Complexity" value={Math.round(node.metrics.complexity)} />
          <Metric label="Imported by" value={node.metrics.fan_in} accent={node.metrics.fan_in > 12 ? "#F76B15" : undefined} />
          <Metric label="Imports" value={node.metrics.fan_out} />
        </div>

        {node.summary && <p className="text-[12.5px] text-fg-secondary leading-relaxed">{node.summary}</p>}

        {node.metrics.findings > 0 && (
          <div className="flex items-center gap-2 text-[12.5px] rounded-lg px-3 py-2.5 bg-sev-critical/10 border border-sev-critical/25">
            <FileWarning size={15} className="text-sev-critical shrink-0" />
            <span className="text-fg-secondary">
              <span className="text-sev-critical font-semibold">{node.metrics.findings}</span> finding
              {node.metrics.findings > 1 ? "s" : ""} in this module
            </span>
          </div>
        )}

        <Relist
          title="Imports"
          hint={trace ? "downstream" : undefined}
          icon={<ArrowDownRight size={13} className="text-[#9D7CD8]" />}
          nodes={imports}
          onPick={onPick}
          empty="No outgoing dependencies"
        />
        <Relist
          title="Imported by"
          hint={trace ? "upstream" : undefined}
          icon={<ArrowUpRight size={13} className="text-[#7AA2F7]" />}
          nodes={importedBy}
          onPick={onPick}
          empty="Nothing depends on this module"
        />
      </div>
    </div>
  );
}

function Relist({
  title, hint, icon, nodes, onPick, empty,
}: {
  title: string;
  hint?: string;
  icon: React.ReactNode;
  nodes: GraphNode[];
  onPick: (n: GraphNode) => void;
  empty: string;
}) {
  return (
    <div>
      <div className="flex items-center gap-1.5 mb-2">
        {icon}
        <span className="text-[12px] font-medium text-fg-secondary">{title}</span>
        <span className="text-[11px] font-mono text-fg-tertiary tabular-nums">{nodes.length}</span>
        {hint && <span className="ml-auto text-[10.5px] uppercase tracking-wide text-fg-faint">{hint}</span>}
      </div>
      {nodes.length === 0 ? (
        <div className="text-[12px] text-fg-tertiary">{empty}</div>
      ) : (
        <div className="space-y-0.5">
          {nodes.slice(0, 14).map((n) => (
            <button
              key={n.id}
              onClick={() => onPick(n)}
              className="w-full flex items-center gap-2 text-left px-2 py-1.5 rounded-md hover:bg-ink-hover transition-colors group"
            >
              <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: NODE_HEALTH_COLOR[n.health] }} />
              <span className="text-[12.5px] text-fg-secondary group-hover:text-fg truncate">{n.label}</span>
              <span className="ml-auto text-[10.5px] font-mono text-fg-faint truncate max-w-[40%]">{n.layer}</span>
            </button>
          ))}
          {nodes.length > 14 && <div className="text-[11px] text-fg-tertiary px-2 pt-1">+{nodes.length - 14} more</div>}
        </div>
      )}
    </div>
  );
}

function Overview({
  graph, byId, onPick,
}: {
  graph: ArchitectureGraph;
  byId: Map<string, GraphNode>;
  onPick: (n: GraphNode) => void;
}) {
  const god = graph.nodes.filter((n) => n.is_god_object);
  return (
    <div className="flex flex-col h-full overflow-y-auto">
      <div className="px-4 py-3.5 border-b border-line-subtle flex items-center gap-2">
        <Boxes size={15} className="text-fg-secondary" />
        <span className="text-[13px] font-medium text-fg-secondary">Module map</span>
      </div>

      <div className="px-4 py-4 space-y-5">
        <p className="text-[12.5px] text-fg-tertiary leading-relaxed">
          Each card is a module — drag to rearrange, click to inspect its dependencies and findings. The
          icon tint follows the active encoding; red dashed links mark dependency cycles.
        </p>

        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11.5px] font-mono text-fg-tertiary">
          <span><span style={{ color: NODE_HEALTH_COLOR.healthy }}>●</span> healthy</span>
          <span><span style={{ color: NODE_HEALTH_COLOR.moderate }}>●</span> coupled</span>
          <span><span style={{ color: NODE_HEALTH_COLOR.critical }}>●</span> critical</span>
          <span className="text-sev-critical">— — cycle</span>
        </div>

        {graph.cycles.length > 0 && (
          <div>
            <div className="flex items-center gap-2 text-[12.5px] font-medium text-sev-critical mb-2.5">
              <AlertTriangle size={14} /> {graph.cycles.length} circular {graph.cycles.length === 1 ? "dependency" : "dependencies"}
            </div>
            <div className="space-y-1.5">
              {graph.cycles.slice(0, 6).map((c, i) => {
                const first = byId.get(c[0]);
                return (
                  <button
                    key={i}
                    onClick={() => first && onPick(first)}
                    className="w-full text-left text-[11.5px] font-mono text-fg-secondary hover:text-fg bg-ink-elevated/50 hover:bg-ink-hover rounded-lg px-3 py-2 transition-colors"
                  >
                    {c.map((p) => p.split("/").slice(-1)[0]).join(" → ")} →{" "}
                    <span className="text-fg-tertiary">{c[0].split("/").slice(-1)[0]}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {god.length > 0 && (
          <div>
            <div className="text-[12.5px] font-medium text-warn mb-2.5">God objects ({god.length})</div>
            <div className="space-y-0.5">
              {god.slice(0, 10).map((n) => (
                <button
                  key={n.id}
                  onClick={() => onPick(n)}
                  className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-md hover:bg-ink-hover transition-colors text-left group"
                >
                  <span className="text-[12.5px] font-mono text-fg-secondary group-hover:text-fg truncate">{n.label}</span>
                  <span className="text-[11px] text-fg-tertiary tabular-nums shrink-0">{n.metrics.fan_in + n.metrics.fan_out} deps</span>
                </button>
              ))}
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

function Metric({ label, value, accent }: { label: string; value: number; accent?: string }) {
  return (
    <div className="bg-ink-elevated/50 rounded-lg px-3 py-2.5">
      <div className="text-[10.5px] text-fg-tertiary uppercase tracking-wide">{label}</div>
      <div className="text-[18px] font-semibold tabular-nums mt-0.5" style={accent ? { color: accent } : undefined}>
        {value}
      </div>
    </div>
  );
}
