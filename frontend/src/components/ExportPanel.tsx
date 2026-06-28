import { useEffect, useState } from "react";
import { Download, FileJson, FileText, FileType, Sparkles, Terminal } from "lucide-react";
import type { AnalysisReport, ContextExport } from "../lib/types";
import { CopyButton } from "./primitives";
import { exportUrls, getBlob } from "../lib/api";

export default function ExportPanel({
  reportId,
  context,
  meta,
}: {
  reportId: string;
  context: ContextExport;
  meta: AnalysisReport["meta"];
}) {
  const [blob, setBlob] = useState(context.llm_context_blob || "");
  const urls = exportUrls(reportId);

  useEffect(() => {
    if (!blob) getBlob(reportId).then(setBlob).catch(() => {});
  }, [reportId, blob]);

  const llmPrompt = `Here is an AI-generated intelligence report for the ${meta.name} codebase.\n\n${blob}\n\nBased on this, what are the top 3 things the team should fix before their next release?`;

  return (
    <div className="divide-y divide-line-subtle">
      {/* Artifacts: downloads + the LLM context blob */}
      <div className="grid lg:grid-cols-2 gap-x-12 gap-y-9 pb-9">
        <section>
          <div className="eyebrow mb-4">Download</div>
          <div className="flex flex-wrap gap-2">
            <DownloadLink href={urls.markdown} icon={<FileText size={15} />} label="Markdown" />
            <DownloadLink href={urls.json} icon={<FileJson size={15} />} label="JSON" />
            <DownloadLink href={urls.pdf} icon={<FileType size={15} />} label="PDF" />
          </div>

          <div className="mt-8">
            <div className="eyebrow flex items-center gap-2 mb-3">
              <Sparkles size={13} className="text-ok" /> Drop into any LLM
            </div>
            <p className="text-[13px] text-fg-secondary leading-relaxed mb-3.5 max-w-[44ch]">
              A token-efficient context another model can reason about — no source code required.
            </p>
            <CopyButton text={llmPrompt} label="Copy ready-to-paste prompt" className="w-full justify-center" />
          </div>
        </section>

        <section className="lg:border-l lg:border-line-subtle lg:pl-12 min-w-0">
          <div className="flex items-center justify-between mb-4">
            <div className="eyebrow flex items-center gap-2">
              <Terminal size={13} className="text-ok" /> LLM context blob
            </div>
            <CopyButton text={blob} label="Copy" />
          </div>
          <pre className="mono text-[11.5px] px-4 py-3.5 overflow-auto max-h-[360px] text-fg-secondary whitespace-pre-wrap leading-relaxed bg-ink-elevated/40 border border-line-subtle rounded-lg no-scrollbar">
            {blob || "Generating…"}
          </pre>
        </section>
      </div>

      <Section title="Executive summary">{context.codebase_summary}</Section>
      <Section title="Architecture overview">{context.architecture_overview}</Section>

      {context.knowledge_gaps.length > 0 && (
        <div className="py-9">
          <div className="eyebrow mb-4">Knowledge gaps</div>
          <ul className="space-y-2.5">
            {context.knowledge_gaps.map((g, i) => (
              <li key={i} className="text-[13.5px] text-fg-secondary flex gap-2.5 leading-relaxed">
                <span className="text-warn mt-1.5 text-[8px]">●</span>
                {g}
              </li>
            ))}
          </ul>
        </div>
      )}

      <Section title="Onboarding guide" mono>
        {context.onboarding_guide}
      </Section>
    </div>
  );
}

function Section({ title, children, mono }: { title: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <div className="py-9 last:pb-0">
      <div className="eyebrow mb-4">{title}</div>
      {mono ? (
        <pre className="text-[13px] text-fg-secondary whitespace-pre-wrap leading-relaxed font-sans max-w-[88ch]">
          {children}
        </pre>
      ) : (
        <p className="text-[14px] text-fg-secondary leading-relaxed max-w-[88ch]">{children}</p>
      )}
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
