import { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Radio } from "lucide-react";
import type { AgentMessage } from "../lib/types";
import { agentIcon } from "../lib/icons";

const KIND_META: Record<string, { label: string; color: string }> = {
  plan: { label: "dispatch", color: "#7AA2F7" },
  handoff: { label: "handoff", color: "#7DCFFF" },
  escalate: { label: "escalate", color: "#F76B15" },
  verify: { label: "verify", color: "#E0B015" },
  info: { label: "info", color: "#8A8A8E" },
};

const AGENT_LABEL: Record<string, string> = {
  supervisor: "Supervisor",
  mapper: "MapperAgent",
  bughunter: "BugHunter",
  vuln: "VulnAgent",
  debt: "DebtAgent",
  refactor: "RefactorAgent",
  ux: "UXAgent",
  verifier: "Verifier",
  exporter: "ContextExporter",
};

const AGENT_ICON: Record<string, string> = {
  supervisor: "compass",
  mapper: "map",
  bughunter: "bug",
  vuln: "shield",
  debt: "layers",
  refactor: "scissors",
  ux: "monitor",
  verifier: "shield-check",
  exporter: "package",
};

export default function AgentFeed({ messages, live }: { messages: AgentMessage[]; live: boolean }) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  return (
    <div className="rounded-card border border-line-subtle bg-ink-card/40 overflow-hidden flex flex-col h-full">
      <div className="flex items-center gap-2 px-4 h-10 border-b border-line-subtle shrink-0">
        <Radio size={13} className={live ? "text-ok animate-pulse" : "text-fg-tertiary"} />
        <span className="text-[12.5px] font-medium">Coordination feed</span>
        <span className="ml-auto text-[11px] text-fg-tertiary tabular-nums">{messages.length}</span>
      </div>
      <div ref={scrollRef} className="flex-1 overflow-y-auto no-scrollbar px-3 py-2.5 space-y-1.5 min-h-[120px] max-h-[420px]">
        {messages.length === 0 ? (
          <div className="text-[12px] text-fg-tertiary px-1 py-3">
            {live ? "Waiting for the swarm to coordinate…" : "No coordination messages."}
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {messages.map((m, i) => (
              <MessageRow key={m.id || i} m={m} />
            ))}
          </AnimatePresence>
        )}
      </div>
    </div>
  );
}

function MessageRow({ m }: { m: AgentMessage }) {
  const kind = KIND_META[m.kind] || KIND_META.info;
  const SenderIcon = agentIcon(AGENT_ICON[m.sender] || "");
  const recipient = m.recipient ? AGENT_LABEL[m.recipient] || m.recipient : null;
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="rounded-lg border border-line-subtle/70 bg-ink-card/50 px-3 py-2"
    >
      <div className="flex items-center gap-1.5 text-[11px] mb-1">
        <SenderIcon size={11} className="text-fg-secondary shrink-0" />
        <span className="font-medium text-fg-secondary">{AGENT_LABEL[m.sender] || m.sender}</span>
        {recipient && (
          <>
            <ArrowRight size={10} className="text-fg-faint shrink-0" />
            <span className="text-fg-tertiary">{recipient}</span>
          </>
        )}
        <span
          className="ml-auto rounded-pill px-1.5 py-0.5 text-[9.5px] font-medium uppercase tracking-wide shrink-0"
          style={{ color: kind.color, background: `${kind.color}1a` }}
        >
          {kind.label}
        </span>
      </div>
      <p className="text-[12px] text-fg-secondary leading-snug">{m.text}</p>
    </motion.div>
  );
}
