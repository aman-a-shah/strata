import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Copy,
  Download,
  FolderGit2,
  GitBranch,
  GitPullRequest,
  Loader2,
  ShieldCheck,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import type { Fix, FixStatus } from "../lib/types";
import { useStore } from "../lib/store";
import { patchUrl, openPullRequest, applyLocal, type ApplyLocalResult } from "../lib/api";
import { gradeColor } from "../lib/format";
import { EmptyState, useCountUp } from "./primitives";
import DiffView from "./DiffView";

/* ------------------------------------------------------------------ *
 * The "Fix" tab — Strata's swarm found + verified issues; here the user
 * applies the fixes and watches them get re-verified, with the health
 * climbing. Idle → running (streaming fixes) → done (result banner +
 * health climb + downloadable patch).
 * ------------------------------------------------------------------ */

const GREEN = "#30A46C";
const BLUE = "#7AA2F7";
const RED = "#E5484D";
const NEUTRAL = "#8A8A8E";

const STATUS_META: Record<FixStatus, { label: string; color: string; icon: "dot" | "check" | "x" | "spin" }> = {
  proposed: { label: "Proposed", color: NEUTRAL, icon: "dot" },
  applied: { label: "Applied", color: BLUE, icon: "spin" },
  verified: { label: "Verified", color: GREEN, icon: "check" },
  failed: { label: "Failed", color: RED, icon: "x" },
};

function StatusChip({ status }: { status: FixStatus }) {
  const m = STATUS_META[status];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-pill px-2 py-[3px] text-[11px] font-medium transition-colors"
      style={{ color: m.color, background: `${m.color}14`, border: `1px solid ${m.color}33` }}
    >
      {m.icon === "check" && <Check size={11} />}
      {m.icon === "x" && <X size={11} />}
      {m.icon === "spin" && <Loader2 size={11} className="animate-spin" />}
      {m.icon === "dot" && <span className="w-1.5 h-1.5 rounded-full" style={{ background: m.color }} />}
      {m.label}
    </span>
  );
}

function FixRow({ fix, index, defaultOpen }: { fix: Fix; index: number; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const sevColor = STATUS_META[fix.status].color;

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1], delay: Math.min(index * 0.04, 0.2) }}
      className="fade-card overflow-hidden"
    >
      {/* header row */}
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between gap-3 px-4 h-12 border-b border-line-subtle text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles size={14} className="shrink-0" style={{ color: sevColor }} />
          <span className="text-[14px] font-semibold truncate text-fg">{fix.title}</span>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <StatusChip status={fix.status} />
          <ChevronDown
            size={15}
            className="text-fg-tertiary transition-transform"
            style={{ transform: open ? "rotate(180deg)" : "none" }}
          />
        </div>
      </button>

      {/* file + line */}
      <div className="flex items-center justify-between gap-3 px-4 h-9 border-b border-line-subtle">
        <span className="font-mono text-[12px] text-fg-secondary truncate">
          {fix.file}
          {fix.line_start != null && <span className="text-fg-tertiary"> · line {fix.line_start}</span>}
        </span>
        <span className="font-mono text-[11px] text-fg-faint shrink-0 tabular-nums">
          {Math.round(fix.confidence * 100)}% conf
        </span>
      </div>

      {/* explanation */}
      {fix.explanation && (
        <div
          className="flex items-start gap-2.5 px-4 py-3 border-b border-line-subtle text-[12.5px] leading-relaxed text-fg-secondary"
          style={{ background: `${sevColor}09` }}
        >
          <Wand2 size={14} className="mt-[2px] shrink-0" style={{ color: sevColor }} />
          <p className="min-w-0">{fix.explanation}</p>
        </div>
      )}

      {fix.note && fix.status === "failed" && (
        <div className="px-4 py-2.5 border-b border-line-subtle text-[12px] text-fg-tertiary flex gap-2">
          <span className="font-medium shrink-0" style={{ color: RED }}>
            Note:
          </span>
          <span>{fix.note}</span>
        </div>
      )}

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <DiffView before={fix.original_code} after={fix.new_code} language={fix.language} />
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

/** Two big animated numbers (before → after) with the grade tints. */
function HealthClimb({
  before,
  after,
  gradeBefore,
  gradeAfter,
}: {
  before: number;
  after: number;
  gradeBefore: string;
  gradeAfter: string;
}) {
  const afterDisplay = useCountUp(after, 1100);
  return (
    <div className="flex items-center justify-center gap-6 sm:gap-10 py-2">
      <ScorePillar score={before} grade={gradeBefore} label="Before" muted />
      <motion.div
        initial={{ opacity: 0, x: -6 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ delay: 0.25, duration: 0.5 }}
      >
        <ArrowRight size={26} className="text-fg-tertiary" />
      </motion.div>
      <ScorePillar score={afterDisplay} grade={gradeAfter} label="After" />
    </div>
  );
}

function ScorePillar({
  score,
  grade,
  label,
  muted = false,
}: {
  score: number;
  grade: string;
  label: string;
  muted?: boolean;
}) {
  const color = gradeColor(grade);
  return (
    <div className="flex flex-col items-center gap-1.5">
      <span className="font-mono text-[10px] tracking-[0.18em] uppercase text-fg-faint">{label}</span>
      <span
        className="text-[52px] font-bold leading-none tabular-nums"
        style={{ color: muted ? "#56565C" : color }}
      >
        {score}
      </span>
      <span
        className="font-mono text-[13px] font-medium px-2 py-0.5 rounded-pill"
        style={{
          color: muted ? "#7A7A82" : color,
          background: muted ? "transparent" : `${color}14`,
        }}
      >
        Grade {grade}
      </span>
    </div>
  );
}

export default function FixView() {
  const reportId = useStore((s) => s.reportId);
  const findings = useStore((s) => s.findings);
  const fixes = useStore((s) => s.fixes);
  const fixResult = useStore((s) => s.fixResult);
  const healthDelta = useStore((s) => s.healthDelta);
  const fixPhase = useStore((s) => s.fixPhase);
  const runFix = useStore((s) => s.runFix);
  const [applyResult, setApplyResult] = useState<ApplyLocalResult | null>(null);

  const fixable = findings.filter((f) => f.file && f.line_start != null && f.verified !== false);

  /* -------------------------------- IDLE -------------------------------- */
  if (fixPhase === "idle") {
    if (!reportId || fixable.length === 0) {
      return (
        <EmptyState
          icon={<Wand2 size={30} />}
          title="Nothing to fix yet"
          sub="Run an analysis first — once the swarm finds and verifies issues with a known file and line, FixerAgent can patch them here."
        />
      );
    }

    return (
      <div className="max-w-3xl mx-auto">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          className="fade-card overflow-hidden relative"
        >
          <div className="px-8 py-10 text-center">
            <div
              className="inline-flex items-center justify-center w-14 h-14 rounded-card mb-5"
              style={{ background: `${GREEN}14`, border: `1px solid ${GREEN}33` }}
            >
              <Wand2 size={26} style={{ color: GREEN }} />
            </div>
            <h2 className="text-[26px] font-bold tracking-tight text-display">Fix it, don't just flag it</h2>
            <p className="text-[14px] text-fg-secondary mt-3 max-w-lg mx-auto leading-relaxed">
              FixerAgent rewrites every verified finding into a concrete patch, applies it, and then{" "}
              <span className="text-fg font-medium">re-runs the analysis to prove each fix</span> — confirming the
              issue is gone and no regressions slipped in.
            </p>

            <div className="flex items-center justify-center gap-2 mt-6">
              <span
                className="inline-flex items-center gap-2 rounded-pill px-3 py-1.5 text-[13px] font-medium"
                style={{ background: `${BLUE}12`, color: BLUE, border: `1px solid ${BLUE}30` }}
              >
                <ShieldCheck size={14} />
                {fixable.length} fixable {fixable.length === 1 ? "issue" : "issues"} ready
              </span>
            </div>

            <button onClick={runFix} className="btn-primary mt-7 text-[15px] px-6 py-3">
              <Wand2 size={16} />
              Apply all &amp; verify
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  const done = fixPhase === "done" && fixResult;

  return (
    <div className="space-y-6">
      {/* ------------------------------ RUNNING header ------------------------------ */}
      {fixPhase === "running" && (
        <div className="flex items-center gap-3">
          <Loader2 size={18} className="animate-spin" style={{ color: BLUE }} />
          <div>
            <h2 className="text-[17px] font-semibold tracking-tight text-display">Fixing &amp; re-verifying…</h2>
            <p className="text-[12.5px] text-fg-tertiary mt-0.5">
              Applying patches and re-running analysis to prove each fix.
            </p>
          </div>
          {fixes.length > 0 && (
            <span className="ml-auto text-[12px] font-mono text-fg-tertiary tabular-nums">
              {fixes.length} fix{fixes.length === 1 ? "" : "es"}
            </span>
          )}
        </div>
      )}

      {/* ------------------------------ DONE banner ------------------------------ */}
      {done && healthDelta && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          className="card overflow-hidden"
        >
          {/* headline metrics */}
          <div className="grid grid-cols-3 divide-x divide-line-subtle border-b border-line-subtle">
            <Metric value={healthDelta.resolved} label="issues resolved" color={GREEN} />
            <Metric value={fixResult.verified} label="verified" color={BLUE} />
            <Metric
              value={healthDelta.introduced}
              label="regressions"
              color={healthDelta.introduced === 0 ? GREEN : RED}
            />
          </div>

          {/* health climb */}
          <div className="px-6 py-7">
            <HealthClimb
              before={healthDelta.before}
              after={healthDelta.after}
              gradeBefore={healthDelta.grade_before}
              gradeAfter={healthDelta.grade_after}
            />
            <p className="text-center text-[13px] text-fg-tertiary mt-4">
              {healthDelta.after > healthDelta.before ? (
                <>
                  Health climbed{" "}
                  <span className="font-semibold" style={{ color: GREEN }}>
                    +{healthDelta.after - healthDelta.before}
                  </span>{" "}
                  after re-verification.
                </>
              ) : (
                <>
                  <span className="font-semibold" style={{ color: GREEN }}>
                    {healthDelta.resolved}
                  </span>{" "}
                  {healthDelta.resolved === 1 ? "issue" : "issues"} resolved and re-verified clean.
                </>
              )}
            </p>
          </div>

          {/* delivery row */}
          <div className="flex flex-wrap items-center gap-3 px-6 py-4 border-t border-line-subtle bg-ink-elevated">
            {reportId && fixResult.patch_available && (
              <a href={patchUrl(reportId)} download className="btn-outline text-[13px]">
                <Download size={14} />
                Download patch
              </a>
            )}
            {reportId && <ApplyLocalButton reportId={reportId} onApplied={setApplyResult} />}
            {reportId && <OpenPrButton reportId={reportId} />}
            <span className="ml-auto text-[12px] font-mono text-fg-faint tabular-nums">
              {fixResult.applied} applied · {fixResult.failed} failed
            </span>
          </div>

          {applyResult && <LocalResultCard res={applyResult} />}
        </motion.div>
      )}

      {/* ------------------------------ fixes list ------------------------------ */}
      <div className="space-y-4">
        {fixes.map((fix, i) => (
          <FixRow
            key={fix.id}
            fix={fix}
            index={i}
            defaultOpen={done ? fix.status === "verified" || i < 3 : i < 1}
          />
        ))}
      </div>
    </div>
  );
}

function Metric({ value, label, color }: { value: number; label: string; color: string }) {
  const display = useCountUp(value, 800);
  return (
    <div className="flex flex-col items-center justify-center gap-1 py-5 px-3">
      <span className="text-[34px] font-bold leading-none tabular-nums" style={{ color }}>
        {display}
      </span>
      <span className="text-[12px] text-fg-tertiary text-center">{label}</span>
    </div>
  );
}

/* ----- Apply to a reviewable local git checkout (new branch, uncommitted) ----- */
function ApplyLocalButton({
  reportId,
  onApplied,
}: {
  reportId: string;
  onApplied: (res: ApplyLocalResult) => void;
}) {
  const [status, setStatus] = useState<"idle" | "working" | "done" | "error">("idle");
  const [err, setErr] = useState<string | null>(null);

  const go = async () => {
    setStatus("working");
    setErr(null);
    try {
      onApplied(await applyLocal(reportId));
      setStatus("done");
    } catch (e: any) {
      setErr(e?.message || "Could not write fixes to a local copy.");
      setStatus("error");
    }
  };

  return (
    <div className="relative group">
      <button onClick={go} disabled={status === "working"} className="btn-outline text-[13px]">
        {status === "working" ? <Loader2 size={14} className="animate-spin" /> : <FolderGit2 size={14} />}
        {status === "working" ? "Writing…" : status === "done" ? "Applied locally ✓" : "Apply to local copy"}
      </button>
      {err && (
        <span className="absolute left-0 top-full mt-2 max-w-[280px] rounded-lg bg-ink-elevated border border-line px-2.5 py-1.5 text-[11px] text-sev-critical z-10">
          {err}
        </span>
      )}
    </div>
  );
}

/* ----- Where the fixes landed on disk + how to review / commit / push ----- */
function LocalResultCard({ res }: { res: ApplyLocalResult }) {
  const cd = `cd ${res.path}`;
  const commands =
    res.vcs === "git"
      ? [
          cd,
          "git diff",
          'git commit -am "Apply Strata fixes"',
          ...(res.has_remote && res.branch ? [`git push -u origin ${res.branch}`] : []),
        ]
      : [cd];

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className="border-t border-line-subtle px-6 py-5 bg-ink-card/40"
    >
      <div className="flex items-center gap-2 mb-3">
        <FolderGit2 size={15} style={{ color: GREEN }} />
        <span className="text-[13.5px] font-semibold text-fg">
          {res.in_place ? "Fixes written to your repo" : "Reviewable copy ready"}
        </span>
        {res.branch && (
          <span
            className="inline-flex items-center gap-1 rounded-pill px-2 py-[2px] text-[11px] font-mono"
            style={{ color: BLUE, background: `${BLUE}14`, border: `1px solid ${BLUE}33` }}
          >
            <GitBranch size={10} /> {res.branch}
          </span>
        )}
      </div>

      <p className="text-[12.5px] text-fg-secondary leading-relaxed mb-3">
        {res.vcs === "git" ? (
          <>
            {res.files.length} file{res.files.length === 1 ? "" : "s"} patched as{" "}
            <span className="text-fg font-medium">uncommitted changes</span> on a new branch
            {res.in_place ? " in your repo" : " in a local clone"}
            {res.base_branch ? <> (cut from <span className="font-mono">{res.base_branch}</span>)</> : null}. Review the
            diff, then commit &amp; push if you like it.
            {!res.has_remote && !res.in_place && (
              <> This copy has no remote — add one to push, or just keep it as a local reference.</>
            )}
          </>
        ) : (
          <>
            {res.files.length} file{res.files.length === 1 ? "" : "s"} written to a folder that isn&apos;t a git repo —
            review the changes in your editor.
          </>
        )}
      </p>

      <div className="rounded-lg border border-line-subtle bg-ink-elevated overflow-hidden">
        <div className="flex items-center justify-between px-3 h-8 border-b border-line-subtle">
          <span className="font-mono text-[10.5px] tracking-wide uppercase text-fg-faint">review &amp; ship</span>
          <CopyButton text={commands.join("\n")} />
        </div>
        <pre className="px-3.5 py-3 text-[12px] font-mono leading-relaxed text-fg-secondary overflow-x-auto">
          {commands.map((c, i) => (
            <div key={i}>
              <span className="text-fg-faint select-none">$ </span>
              {c}
            </div>
          ))}
        </pre>
      </div>

      <details className="mt-2.5">
        <summary className="text-[11.5px] text-fg-tertiary cursor-pointer hover:text-fg-secondary">
          {res.files.length} changed file{res.files.length === 1 ? "" : "s"}
        </summary>
        <ul className="mt-1.5 space-y-0.5">
          {res.files.map((f) => (
            <li key={f} className="font-mono text-[11.5px] text-fg-tertiary truncate">
              {f}
            </li>
          ))}
        </ul>
      </details>
    </motion.div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => {
        navigator.clipboard?.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1400);
      }}
      className="inline-flex items-center gap-1 text-[11px] text-fg-tertiary hover:text-fg transition-colors"
    >
      {copied ? <Check size={11} /> : <Copy size={11} />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

/* ----- Open-PR action (works when signed in + a GitHub-sourced repo) ----- */
function OpenPrButton({ reportId }: { reportId: string }) {
  const [status, setStatus] = useState<"idle" | "opening" | "done" | "error">("idle");
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const go = async () => {
    setStatus("opening");
    setErr(null);
    try {
      const u = await openPullRequest(reportId);
      setUrl(u);
      setStatus("done");
      window.open(u, "_blank", "noopener");
    } catch (e: any) {
      setErr(e?.message || "Could not open a pull request.");
      setStatus("error");
    }
  };

  if (status === "done" && url) {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" className="btn-outline text-[13px]">
        <GitPullRequest size={14} /> PR opened ↗
      </a>
    );
  }
  return (
    <div className="relative group">
      <button onClick={go} disabled={status === "opening"} className="btn-outline text-[13px]">
        <GitPullRequest size={14} />
        {status === "opening" ? "Opening PR…" : "Open PR"}
      </button>
      {err && <span className="absolute left-0 top-full mt-2 whitespace-nowrap rounded-lg bg-ink-elevated border border-line px-2.5 py-1.5 text-[11px] text-sev-critical z-10">{err}</span>}
    </div>
  );
}
