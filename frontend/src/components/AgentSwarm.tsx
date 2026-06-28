import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown, Loader2 } from "lucide-react";
import type { AgentStatus } from "../lib/types";
import { agentIcon } from "../lib/icons";
import { fmtMs, fmtNum, fmtTps } from "../lib/format";

// One neutral accent — agents are identified by mark + name, not by hue.
const ACCENT = "#E6E6EA";

const AGENT_DESC: Record<string, string> = {
  supervisor: "Plans the run before the swarm fans out — ranks hotspot files, assigns each specialist a focus, and dispatches the agents in coordinated waves.",
  verifier: "Adversarially cross-checks every other agent's findings — confirms the real ones, downgrades the over-rated, and drops false positives with a rationale.",
  mapper: "Builds the live dependency graph — every module, import and data flow — and reads architecture diagrams from the README.",
  bughunter: "Hunts correctness defects the linter misses: race conditions, unhandled rejections, null paths and load-only logic errors.",
  vuln: "Runs a full security audit — secrets, injection, broken auth, OWASP Top 10 — mapping every finding to a CWE and a fix.",
  debt: "Scores technical debt per file: god objects, cycles, duplication and complexity, with remediation in engineer-days.",
  refactor: "Turns the highest-priority findings into concrete before/after code rewrites you can paste in.",
  ux: "Renders the app in a real browser, screenshots it, and critiques the interface with vision — flagging 'AI slop', low contrast, weak hierarchy and placeholder copy.",
  exporter: "Synthesizes everything into an LLM-ready context package — Markdown, JSON, a board-ready PDF and a paste-anywhere blob.",
};

export default function AgentSwarm({
  agents,
  compact = false,
  expandable = false,
}: {
  agents: AgentStatus[];
  compact?: boolean;
  expandable?: boolean;
}) {
  const [sel, setSel] = useState<string | null>(null);
  const selected = expandable ? agents.find((a) => a.agent === sel) ?? null : null;

  return (
    <div>
      <div className={`grid gap-2 ${compact ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-6" : "grid-cols-2 md:grid-cols-3 lg:grid-cols-6"}`}>
        {agents.map((a, i) => (
          <AgentChip
            key={a.agent}
            agent={a}
            delay={i * 0.04}
            compact={compact}
            selectable={expandable}
            active={sel === a.agent}
            onClick={() => expandable && setSel((s) => (s === a.agent ? null : a.agent))}
          />
        ))}
      </div>

      {expandable && (
        <AnimatePresence initial={false}>
          {selected && <AgentDetail key={selected.agent} agent={selected} />}
        </AnimatePresence>
      )}
    </div>
  );
}

function AgentChip({
  agent,
  delay,
  compact,
  selectable,
  active,
  onClick,
}: {
  agent: AgentStatus;
  delay: number;
  compact: boolean;
  selectable: boolean;
  active: boolean;
  onClick: () => void;
}) {
  const Icon = agentIcon(agent.icon);
  const done = agent.state === "done";
  const running = agent.state === "running" || agent.state === "streaming";
  const lit = done || running;

  return (
    <motion.button
      type="button"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay }}
      onClick={onClick}
      className={`group relative text-left rounded-lg border overflow-hidden transition-colors duration-200 ${
        compact ? "px-3 py-2" : "px-3 py-2.5"
      } ${active ? "border-line-strong bg-ink-card" : "border-line-subtle bg-ink-card/40 hover:border-line"} ${
        selectable ? "cursor-pointer" : "cursor-default"
      }`}
    >
      <div className="flex items-center gap-2">
        <span className="shrink-0 transition-colors duration-200" style={{ color: lit ? ACCENT : "#56565C" }}>
          <Icon size={15} strokeWidth={0.77} />
        </span>
        <span className="text-[12.5px] font-medium truncate flex-1 min-w-0">{agent.label}</span>
        <StateDot state={agent.state} />
        {selectable && (
          <ChevronDown size={12} className={`text-fg-faint shrink-0 transition-transform duration-200 ${active ? "rotate-180" : "group-hover:text-fg-tertiary"}`} />
        )}
      </div>

      <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-fg-tertiary">
        <span className="tabular-nums text-fg-secondary font-medium">{agent.findings}</span>
        findings
        {running && agent.tokens_per_sec > 0 && (
          <span className="ml-auto font-mono tabular-nums" style={{ color: ACCENT }}>
            {fmtTps(agent.tokens_per_sec)}<span className="text-fg-tertiary"> t/s</span>
          </span>
        )}
        {done && !compact && <span className="ml-auto font-mono tabular-nums text-fg-tertiary">{fmtMs(agent.duration_ms)}</span>}
      </div>
    </motion.button>
  );
}

function AgentDetail({ agent }: { agent: AgentStatus }) {
  const Icon = agentIcon(agent.icon);
  return (
    <motion.div
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
      className="overflow-hidden"
    >
      <div className="mt-2 rounded-lg border border-line-subtle bg-ink-card/60 p-4">
        <div className="flex items-center gap-2.5 mb-2.5">
          <span className="text-fg-secondary">
            <Icon size={16} strokeWidth={0.77} />
          </span>
          <span className="text-[14px] font-semibold">{agent.label}</span>
          <StateChip state={agent.state} />
        </div>
        <p className="text-[12.5px] text-fg-secondary leading-relaxed mb-4 max-w-[70ch]">
          {AGENT_DESC[agent.agent] || agent.message}
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-line-subtle rounded-lg overflow-hidden border border-line-subtle">
          <DetailStat label="Duration" value={fmtMs(agent.duration_ms)} />
          <DetailStat label="Findings" value={String(agent.findings)} />
          <DetailStat label="Tokens" value={fmtNum(agent.tokens)} />
          <DetailStat label="Throughput" value={agent.tokens_per_sec > 0 ? `${fmtTps(agent.tokens_per_sec)} t/s` : "—"} />
        </div>
        {agent.message && (
          <div className="text-[11.5px] text-fg-tertiary mt-3 font-mono truncate" title={agent.message}>
            {agent.message}
          </div>
        )}
      </div>
    </motion.div>
  );
}

function DetailStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-ink-card px-3.5 py-2.5">
      <div className="font-mono text-[10px] tracking-[0.16em] uppercase text-fg-faint">{label}</div>
      <div className="text-[15px] font-semibold tabular-nums mt-1">{value}</div>
    </div>
  );
}

function StateDot({ state }: { state: string }) {
  if (state === "done") return <Check size={13} className="text-ok shrink-0" />;
  if (state === "error") return <span className="w-1.5 h-1.5 rounded-full bg-sev-critical shrink-0" />;
  if (state === "running" || state === "streaming")
    return <Loader2 size={12} className="animate-spin text-fg-secondary shrink-0" />;
  return <span className="w-1.5 h-1.5 rounded-full bg-fg-faint shrink-0" />;
}

function StateChip({ state }: { state: string }) {
  if (state === "done")
    return (
      <span className="flex items-center gap-1 text-[11px] text-ok font-medium">
        <Check size={12} /> done
      </span>
    );
  if (state === "error") return <span className="text-[11px] text-sev-critical font-medium">error</span>;
  if (state === "running" || state === "streaming")
    return (
      <span className="flex items-center gap-1 text-[11px] font-medium text-fg-secondary">
        <Loader2 size={11} className="animate-spin" /> {state}
      </span>
    );
  return <span className="text-[11px] text-fg-faint font-medium">queued</span>;
}
