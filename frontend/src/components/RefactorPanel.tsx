import { useMemo } from "react";
import { FileCode2, Scissors, Sparkles, ShieldAlert } from "lucide-react";
import { motion } from "framer-motion";
import type { Finding, RefactorSuggestion, Severity } from "../lib/types";
import { CopyButton, EmptyState, SeverityBadge, Tag } from "./primitives";
import { effortLabel, SEVERITY_META } from "../lib/format";
import { agentIcon } from "../lib/icons";
import DiffView from "./DiffView";

const EFFORT_COLOR: Record<string, string> = { small: "#30A46C", medium: "#E0B015", large: "#F76B15" };
const IMPACT_COLOR: Record<string, string> = {
  security: "#E5484D",
  performance: "#7AA2F7",
  maintainability: "#30A46C",
  correctness: "#9D7CD8",
  architecture: "#E0AF68",
};

// originating agent → display name + icon key (mirrors the swarm)
const AGENT_LABEL: Record<string, string> = {
  vuln: "VulnAgent",
  bughunter: "BugHunter",
  debt: "DebtAgent",
  mapper: "MapperAgent",
  refactor: "RefactorAgent",
  exporter: "ContextExporter",
  orchestrator: "Orchestrator",
};
const AGENT_ICON_KEY: Record<string, string> = {
  vuln: "shield",
  bughunter: "bug",
  debt: "layers",
  mapper: "map",
  refactor: "scissors",
  exporter: "package",
};

export default function RefactorPanel({
  refactors,
  findings = [],
}: {
  refactors: RefactorSuggestion[];
  findings?: Finding[];
}) {
  const findingById = useMemo(() => {
    const m = new Map<string, Finding>();
    for (const f of findings) m.set(f.id, f);
    return m;
  }, [findings]);

  if (refactors.length === 0) {
    return (
      <EmptyState
        icon={<Scissors size={30} />}
        title="No refactors yet"
        sub="RefactorAgent turns the highest-priority findings into concrete before/after code rewrites."
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <h2 className="text-[17px] font-semibold tracking-tight text-display">Refactors</h2>
          <p className="text-[13px] text-fg-tertiary mt-1">
            Every finding ships with the fix — a concrete, line-aligned patch you can read at a glance and merge.
          </p>
        </div>
        <span className="text-[12px] text-fg-tertiary font-mono">{refactors.length} suggested</span>
      </div>

      {refactors.map((r, i) => (
        <RefactorItem
          key={r.id}
          r={r}
          index={i}
          related={(r.related_finding_ids || []).map((id) => findingById.get(id)).filter(Boolean) as Finding[]}
        />
      ))}
    </div>
  );
}

function RefactorItem({ r, index, related }: { r: RefactorSuggestion; index: number; related: Finding[] }) {
  const primary = related[0];
  // Prefer the originating finding's severity; otherwise infer from impact.
  const severity: Severity | null = primary
    ? primary.severity
    : r.impact.includes("security")
      ? "high"
      : null;
  const agentKey = primary?.agent ?? "refactor";
  const AgentIcon = agentIcon(AGENT_ICON_KEY[agentKey] ?? "scissors");
  const sevColor = severity ? SEVERITY_META[severity].color : "#30A46C";

  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1], delay: Math.min(index * 0.05, 0.25) }}
      className="fade-card overflow-hidden"
    >
      {/* file header */}
      <div className="flex items-center justify-between gap-3 px-4 h-12 border-b border-line-subtle">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles size={14} className="text-ok shrink-0" />
          <span className="text-[14px] font-semibold truncate">{r.title}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Tag color={EFFORT_COLOR[r.effort]}>{effortLabel(r.effort)}</Tag>
          {r.loc_reduction > 0 && <Tag>−{r.loc_reduction} LOC</Tag>}
        </div>
      </div>

      {r.file && (
        <div className="flex items-center justify-between gap-3 px-4 h-9 border-b border-line-subtle">
          <div className="flex items-center gap-2 font-mono text-[12px] text-fg-secondary min-w-0">
            <FileCode2 size={13} className="text-fg-tertiary shrink-0" />
            <span className="truncate">{r.file}</span>
          </div>
          {severity && (
            <span className="shrink-0">
              <SeverityBadge severity={severity} small />
            </span>
          )}
        </div>
      )}

      {/* attached agent comment — the originating finding, or the rationale */}
      <div
        className="flex items-start gap-2.5 px-4 py-3 border-b border-line-subtle"
        style={{ background: `${sevColor}09` }}
      >
        {primary ? <ShieldAlert size={15} className="mt-[1px] shrink-0" style={{ color: sevColor }} /> : <AgentIcon size={15} className="mt-[1px] shrink-0 text-ok" />}
        <div className="text-[12.5px] leading-relaxed min-w-0">
          <span className="font-semibold">{AGENT_LABEL[agentKey] ?? "RefactorAgent"}</span>
          {primary?.cwe && <span className="text-fg-tertiary"> · {primary.cwe}</span>}
          {primary?.line_start != null && <span className="text-fg-tertiary"> · line {primary.line_start}</span>}
          <p className="text-fg-secondary mt-0.5">{primary?.description || r.rationale}</p>
          {r.impact.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2">
              {r.impact.map((imp) => (
                <Tag key={imp} color={IMPACT_COLOR[imp] || "#8A8A8E"}>
                  {imp}
                </Tag>
              ))}
            </div>
          )}
        </div>
        <div className="ml-auto shrink-0">
          <CopyButton text={r.after_code} label="Copy fix" />
        </div>
      </div>

      {/* line-aligned before/after diff */}
      <DiffView before={r.before_code} after={r.after_code} language={r.language} />

      {r.test_suggestion && (
        <div className="px-4 py-3 border-t border-line-subtle text-[12.5px] text-fg-secondary flex gap-2">
          <span className="text-fg-tertiary font-medium shrink-0">Test:</span>
          <span>{r.test_suggestion}</span>
        </div>
      )}
    </motion.div>
  );
}
