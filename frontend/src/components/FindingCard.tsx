import { useState } from "react";
import { ChevronRight, FileCode2, Lightbulb, ShieldCheck } from "lucide-react";
import { motion } from "framer-motion";
import type { Finding } from "../lib/types";
import { SeverityBadge, Tag } from "./primitives";
import { SEVERITY_META } from "../lib/format";

export default function FindingCard({ finding, index = 0 }: { finding: Finding; index?: number }) {
  const [open, setOpen] = useState(false);
  const m = SEVERITY_META[finding.severity];

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: Math.min(index * 0.02, 0.3) }}
      className="overflow-hidden border-b border-line-subtle"
      style={{ borderLeftWidth: 2, borderLeftColor: m.color }}
    >
      <button onClick={() => setOpen((o) => !o)} className="w-full text-left px-4 py-3.5 flex items-start gap-3 hover:bg-white/[0.02] transition-colors">
        <ChevronRight
          size={15}
          className={`text-fg-tertiary mt-1 shrink-0 transition-transform ${open ? "rotate-90" : ""}`}
        />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[14px] font-medium">{finding.title}</span>
            <SeverityBadge severity={finding.severity} small />
          </div>
          <div className="flex items-center gap-2 mt-1 text-[12px] text-fg-tertiary">
            <span>{finding.category}</span>
            {finding.file && (
              <>
                <span className="text-fg-faint">·</span>
                <span className="font-mono flex items-center gap-1">
                  <FileCode2 size={11} />
                  {finding.file}
                  {finding.line_start ? `:${finding.line_start}` : ""}
                </span>
              </>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {finding.verified && (
            <span
              className="inline-flex items-center gap-1 rounded-pill px-1.5 py-0.5 text-[10px] font-medium"
              style={{ color: "#30A46C", background: "#30A46C1a" }}
              title={finding.verify_note || "Confirmed by the Verifier agent"}
            >
              <ShieldCheck size={10} /> verified
            </span>
          )}
          {finding.cwe && <Tag>{finding.cwe}</Tag>}
          {finding.owasp && <Tag color="#E5484D">{finding.owasp}</Tag>}
          {finding.cve && <Tag color="#F76B15">{finding.cve}</Tag>}
        </div>
      </button>

      {open && (
        <div className="px-4 pb-4 pl-11 space-y-3">
          <p className="text-[13.5px] text-fg-secondary leading-relaxed">{finding.description}</p>
          {finding.code_snippet && (
            <pre className="mono bg-ink-elevated border border-line-subtle rounded-lg px-3 py-2.5 overflow-x-auto text-[#C9D1D9]">
              <code>{finding.code_snippet}</code>
            </pre>
          )}
          {finding.suggestion && (
            <div className="flex gap-2 text-[13px] bg-ok/5 border border-ok/15 rounded-lg px-3 py-2.5">
              <Lightbulb size={15} className="text-ok shrink-0 mt-0.5" />
              <span className="text-fg-secondary">
                <span className="text-ok font-medium">Fix · </span>
                {finding.suggestion}
              </span>
            </div>
          )}
          <div className="flex items-center gap-3 text-[11.5px] text-fg-tertiary pt-0.5">
            <span>confidence {Math.round(finding.confidence * 100)}%</span>
            <span className="text-fg-faint">·</span>
            <span>
              {finding.source === "static" ? "static analysis" : "Gemma 4 agent"}
            </span>
          </div>
          {finding.verify_note && (
            <div className="flex gap-2 text-[12px] text-fg-tertiary">
              <ShieldCheck size={13} className="text-ok shrink-0 mt-0.5" />
              <span>
                <span className="text-fg-secondary font-medium">Verifier · </span>
                {finding.verify_note}
              </span>
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
}
