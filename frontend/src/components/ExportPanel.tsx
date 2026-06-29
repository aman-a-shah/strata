import { useEffect, useMemo, useState } from "react";
import { Download, FileJson, FileText, FileType, Bot, ListChecks, ShieldCheck } from "lucide-react";
import type { AnalysisReport, ContextExport } from "../lib/types";
import { CopyButton } from "./primitives";
import { exportUrls, getBlob } from "../lib/api";

/* ------------------------------------------------------------------ *
 * The Export tab is a single deliverable: a complete, AI-coding-agent
 * remediation brief. Paste it into Cursor / Claude Code / Copilot and
 * it fixes every issue Strata found, with explicit, no-ambiguity
 * instructions, locations, and a definition of done per task.
 * ------------------------------------------------------------------ */

export default function ExportPanel({
  reportId,
  context,
  meta,
}: {
  reportId: string;
  context: ContextExport;
  meta: AnalysisReport["meta"];
}) {
  const [report, setReport] = useState(context.remediation_report || "");
  const urls = exportUrls(reportId);

  // The brief is part of the report payload; fall back to the blob endpoint for
  // older/streamed reports that haven't carried it inline.
  useEffect(() => {
    if (!report) getBlob(reportId).then(setReport).catch(() => {});
  }, [reportId, report]);

  const tasks = useMemo(() => (report.match(/^### TASK /gm) || []).length, [report]);
  const refactors = useMemo(() => (report.match(/^### REFACTOR /gm) || []).length, [report]);
  const checkboxes = useMemo(() => (report.match(/^- \[ \] /gm) || []).length, [report]);

  return (
    <div className="space-y-6">
      {/* hero — what this is + the primary action */}
      <div className="fade-card p-6 sm:p-7">
        <div className="flex items-start gap-4">
          <span className="inline-flex items-center justify-center w-11 h-11 rounded-xl shrink-0 bg-ok/10 text-ok">
            <Bot size={22} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[19px] font-bold tracking-tight">Remediation brief for your AI coding agent</h2>
            <p className="text-[13.5px] text-fg-secondary leading-relaxed mt-1.5 max-w-[68ch]">
              One self-contained document that tells an AI coding tool — Cursor, Claude Code, Copilot, Windsurf —
              exactly how to fix <span className="text-fg">every</span> bug, vulnerability, and security issue Strata
              found in {meta.name}. Each issue is a numbered task with its precise location, the offending code, a
              step-by-step fix, how to verify it, and a definition of done. Paste it in and let your agent work.
            </p>

            <div className="flex flex-wrap items-center gap-2 mt-4">
              <CopyButton
                text={report}
                label="Copy the full brief"
                className="!bg-ok/10 !border-ok/30 !text-ok hover:!bg-ok/15"
              />
              <DownloadLink href={urls.markdown} icon={<FileText size={15} />} label="Markdown" />
              <DownloadLink href={urls.json} icon={<FileJson size={15} />} label="JSON" />
              <DownloadLink href={urls.pdf} icon={<FileType size={15} />} label="PDF" />
            </div>

            {report && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 mt-4 text-[12px] text-fg-tertiary">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck size={13} className="text-fg-secondary" /> {tasks} fix task{tasks !== 1 ? "s" : ""}
                </span>
                {refactors > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <FileText size={13} className="text-fg-secondary" /> {refactors} refactor{refactors !== 1 ? "s" : ""}
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <ListChecks size={13} className="text-fg-secondary" /> {checkboxes}-item completion checklist
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* the brief itself — exactly what gets copied */}
      <div className="fade-card overflow-hidden">
        <div className="flex items-center justify-between px-4 h-11 border-b border-line-subtle">
          <div className="eyebrow flex items-center gap-2">
            <FileText size={13} className="text-fg-secondary" /> Full remediation brief
          </div>
          <CopyButton text={report} label="Copy" />
        </div>
        <pre className="mono text-[12px] px-5 py-4 overflow-auto max-h-[70vh] text-fg-secondary whitespace-pre-wrap leading-relaxed">
          {report || "Writing the remediation brief…"}
        </pre>
      </div>
    </div>
  );
}

function DownloadLink({ href, icon, label }: { href: string; icon: React.ReactNode; label: string }) {
  return (
    <a href={href} download className="btn-outline px-3.5 py-2 text-[13px] group">
      <span className="text-fg-tertiary group-hover:text-fg-secondary transition-colors">{icon}</span>
      {label}
      <Download size={13} className="text-fg-faint group-hover:text-fg-tertiary transition-colors" />
    </a>
  );
}
