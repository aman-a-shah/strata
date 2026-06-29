import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  Bug,
  Check,
  ChevronDown,
  GitBranch,
  LayoutGrid,
  Layers,
  Loader2,
  Monitor,
  Network,
  Package,
  RefreshCw,
  Shield,
  Wand2,
  Zap,
} from "lucide-react";
import { useStore } from "../lib/store";
import { agentIcon } from "../lib/icons";
import type { AgentStatus } from "../lib/types";
import { useElapsed } from "../lib/hooks";
import { Logo, Spinner } from "../components/primitives";
import { EngineBadge } from "./Landing";
import GitHubAuth from "../components/GitHubAuth";
import AgentSwarm from "../components/AgentSwarm";
import SwarmPanel from "../components/SwarmPanel";
import FixView from "../components/FixView";
import SpeedHUD from "../components/SpeedHUD";
import OverviewPanel from "../components/OverviewPanel";
import ArchitectureView from "../components/ArchitectureView";
import FindingsPanel from "../components/FindingsPanel";
import DebtPanel from "../components/DebtPanel";
import InterfacePanel from "../components/InterfacePanel";
import ExportPanel from "../components/ExportPanel";
import { fmtMs, fmtTps, gradeColorSoft } from "../lib/format";

const TABS = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "architecture", label: "Architecture", icon: GitBranch },
  { id: "security", label: "Security", icon: Shield },
  { id: "bugs", label: "Bugs", icon: Bug },
  { id: "debt", label: "Tech Debt", icon: Layers },
  { id: "fix", label: "Fix", icon: Wand2 },
  { id: "interface", label: "Vision", icon: Monitor },
  { id: "export", label: "Export", icon: Package },
];

export default function Dashboard({ engine }: { engine: { engine: string; model: string; connected: boolean } | null }) {
  const phase = useStore((s) => s.phase);
  const reset = useStore((s) => s.reset);
  const meta = useStore((s) => s.meta);
  const error = useStore((s) => s.error);

  return (
    <div className="min-h-screen bg-ink">
      <nav className="fixed top-0 inset-x-0 z-50 glass border-b border-line-subtle">
        <div className="max-w-[1180px] mx-auto px-6 md:px-10 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <button onClick={reset} className="btn-ghost px-2 py-1.5 -ml-2" title="New analysis">
              <ArrowLeft size={16} />
            </button>
            <Logo withWord={false} />
            {meta && (
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-fg-faint">/</span>
                <span className="text-[14px] font-medium truncate">{meta.name}</span>
                {meta.url && <span className="text-[12px] text-fg-tertiary font-mono truncate hidden md:block">{meta.url.replace("https://github.com/", "")}</span>}
              </div>
            )}
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <SpeedHUD />
            <EngineBadge engine={engine} />
            <GitHubAuth />
            <button onClick={reset} className="btn-outline px-3 py-1.5 text-[13px]">
              <RefreshCw size={13} /> <span className="hidden sm:inline">New analysis</span>
            </button>
          </div>
        </div>
      </nav>

      <div className="pt-14">
        {phase === "error" ? (
          <ErrorView message={error} onRetry={reset} />
        ) : phase === "idle" ? (
          // During reset the parent transition is animating to the homepage; render
          // nothing rather than a half-populated workspace.
          null
        ) : (
          // One persistent workspace spans connecting → analyzing → complete, so the
          // layout never changes shape — content just fills in and finalizes. No
          // separate "live" view, so nothing snaps when the run finishes.
          <AnalysisWorkspace />
        )}
      </div>
    </div>
  );
}

function AnalysisWorkspace() {
  const store = useStore();
  const [tab, setTab] = useState("overview");
  const [swarmOpen, setSwarmOpen] = useState(false);
  const elapsed = useElapsed();

  // Land at the top whenever a run begins — the dashboard otherwise inherits the
  // landing page's scroll position (e.g. the demos section the card was clicked in).
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const isLive = store.phase !== "complete";
  const { findings, graph, ui, agents, health, speed, meta, context } = store;

  const security = findings.filter((f) => f.agent === "vuln" || f.tags.includes("security"));
  const bugs = findings.filter((f) => f.agent === "bughunter" || (f.tags.includes("bug") && f.agent !== "vuln"));

  const counts: Record<string, number> = {
    overview: 0,
    architecture: graph?.nodes.length ?? 0,
    security: security.length,
    bugs: bugs.length,
    debt: store.debt.length,
    fix: store.fixResult ? store.fixResult.verified : 0,
    interface: ui?.has_interface ? ui.finding_count : 0,
    export: 0,
  };

  // Aggregate throughput = summed rate of every agent generating right now —
  // the headline "N agents × ~2,000 tok/s" number Cerebras makes possible.
  const liveTps = agents.reduce(
    (sum, a) => sum + (a.state === "streaming" || a.state === "running" ? a.tokens_per_sec : 0),
    0,
  );

  const jump = (t: string) => {
    setTab(t);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // "Done" once the terminal data (speed + health) has arrived.
  const done = !isLive && !!speed && !!health;

  return (
    <div className="max-w-[1180px] mx-auto px-6 md:px-10 py-8">
      {/* result header — same line shape whether analyzing or done */}
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-3 mb-7 flex-wrap">
        {done ? (
          <span className="font-mono text-[20px] font-medium leading-none" style={{ color: gradeColorSoft(health!.grade) }}>
            {health!.grade}
          </span>
        ) : (
          <Spinner size={18} />
        )}
        <span className="w-px h-5 bg-line-subtle" />
        <h1 className="text-[16px] font-semibold tracking-tight text-display leading-none">
          {done ? "Analysis complete" : "Analyzing"}
        </h1>
        <span className="text-fg-faint text-[13px]">·</span>
        {done ? (
          <p className="text-[13px] text-fg-tertiary leading-none">
            {findings.length} findings · {store.refactors.length} refactors ·{" "}
            <span className="text-ok font-medium">{fmtMs(speed!.cerebras_ms)}</span> inference ·{" "}
            <span className="text-fg-secondary font-medium">{Math.round(speed!.speedup)}×</span> vs GPU
          </p>
        ) : (
          <p className="text-[13px] text-fg-tertiary leading-none">
            {store.ingestion?.message || "agents fanning out…"} ·{" "}
            <span className="text-fg-secondary font-medium tabular-nums">{findings.length}</span> findings ·{" "}
            {liveTps > 0 ? (
              <>
                <span className="text-ok font-medium tabular-nums">{fmtTps(liveTps)}</span> tok/s aggregate ·{" "}
              </>
            ) : null}
            <span className="font-mono tabular-nums">{fmtMs(elapsed)}</span>
          </p>
        )}
      </motion.div>

      {/* agent strip — collapsible to make room for the active tab */}
      <div className="mb-7">
        <div className="flex items-center justify-between mb-2.5">
          <button
            onClick={() => setSwarmOpen((o) => !o)}
            className="group flex items-center gap-1.5 text-fg-tertiary hover:text-fg-secondary transition-colors"
            title={swarmOpen ? "Collapse the swarm" : "Expand the swarm"}
          >
            <ChevronDown size={13} className={`transition-transform ${swarmOpen ? "" : "-rotate-90"}`} />
            <span className="eyebrow">The swarm</span>
          </button>
          <span className="text-[11.5px] text-fg-tertiary">
            {swarmOpen ? (done ? "click an agent to inspect" : "streaming in parallel") : `${agents.filter((a) => a.state === "done").length}/${agents.length} complete · click to expand`}
          </span>
        </div>
        <AnimatePresence initial={false} mode="wait">
          {swarmOpen ? (
            <motion.div key="full" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
              <AgentSwarm agents={agents} compact expandable />
            </motion.div>
          ) : (
            <motion.div key="condensed" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
              <CondensedSwarm agents={agents} onExpand={() => setSwarmOpen(true)} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* tabs */}
      <div className="sticky top-14 z-30 -mx-6 md:-mx-10 px-6 md:px-10 glass border-b border-line-subtle mb-6">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`relative flex items-center gap-2 px-3.5 py-3 text-[13.5px] font-medium whitespace-nowrap transition-colors ${
                tab === t.id ? "text-fg" : "text-fg-tertiary hover:text-fg-secondary"
              }`}
            >
              <t.icon size={15} strokeWidth={0.88} />
              {t.label}
              {counts[t.id] > 0 && <span className="text-[11px] tabular-nums text-fg-tertiary">{counts[t.id]}</span>}
              {tab === t.id && <span className="absolute left-3.5 right-3.5 -bottom-px h-0.5 bg-fg rounded-full" />}
            </button>
          ))}
        </div>
      </div>

      {/* content — Architecture is a full-bleed canvas; everything else lives in a sheet */}
      <AnimatePresence mode="wait">
        <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          {tab === "architecture" ? (
            graph ? (
              <ArchitectureView graph={graph} reportId={store.reportId || ""} />
            ) : (
              <div className="sheet px-5 md:px-8 pt-6 md:pt-7 pb-28 min-h-[720px]">
                <SheetSkeleton icon={<GitBranch size={26} />} label="Building the dependency graph…" />
              </div>
            )
          ) : (
            <div className="sheet px-5 md:px-8 pt-6 md:pt-7 pb-28 min-h-[720px]">
              {tab === "overview" && (
                <>
                  <OverviewPanel
                    health={health}
                    speed={speed}
                    pace={store.pace}
                    meta={meta}
                    graph={graph}
                    findings={findings}
                    agents={agents}
                    handoffs={store.handoffs}
                    isLive={isLive}
                    context={context}
                    elapsed={elapsed}
                    startedAt={store.startedAt}
                    finishedAt={store.finishedAt}
                    onJump={jump}
                  />
                  <div className="border-t border-line-subtle mt-9 pt-7">
                    <div className="eyebrow mb-4 flex items-center gap-2">
                      <Network size={13} className="text-fg-secondary" /> Coordination
                    </div>
                    <SwarmPanel
                      agents={agents}
                      handoffs={store.handoffs}
                      plan={store.plan}
                      messages={store.messages}
                      verify={store.verify}
                      speed={speed}
                      pace={store.pace}
                      isLive={isLive}
                      showGraph={false}
                    />
                  </div>
                </>
              )}
              {tab === "security" && (
                <FindingsPanel
                  findings={security}
                  title="Vulnerabilities"
                  emptyHint={isLive ? "Auditing for secrets, injection and OWASP issues…" : "No exposed secrets, injection or OWASP issues detected."}
                />
              )}
              {tab === "bugs" && (
                <FindingsPanel
                  findings={bugs}
                  title="Bugs"
                  emptyHint={isLive ? "Hunting for correctness defects beyond the linter…" : "No correctness defects detected beyond the linter."}
                />
              )}
              {tab === "debt" &&
                (store.debt.length === 0 && isLive ? (
                  <SheetSkeleton icon={<Layers size={26} />} label="Scoring technical debt…" />
                ) : (
                  <DebtPanel debt={store.debt} />
                ))}
              {tab === "fix" && <FixView />}
              {tab === "interface" && <InterfacePanel ui={ui} isLive={isLive} />}
              {tab === "export" &&
                (context && meta ? (
                  <ExportPanel reportId={store.reportId || ""} context={context} meta={meta} />
                ) : (
                  <SheetSkeleton icon={<Package size={26} />} label="Writing the remediation brief…" />
                ))}
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/** One-line agent strip shown when "The swarm" is collapsed. */
function CondensedSwarm({ agents, onExpand }: { agents: AgentStatus[]; onExpand: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {agents.map((a) => {
        const Icon = agentIcon(a.icon);
        const done = a.state === "done";
        const running = a.state === "running" || a.state === "streaming";
        const error = a.state === "error";
        const color = error ? "#E5484D" : done ? "#30A46C" : running ? "#E6E6EA" : "#56565C";
        return (
          <button
            key={a.agent}
            onClick={onExpand}
            title={`${a.label} · ${a.state}`}
            className="flex items-center gap-1.5 rounded-pill bg-ink-card/50 hover:bg-ink-card px-2.5 py-1 transition-colors"
          >
            <Icon size={12} strokeWidth={0.83} style={{ color }} />
            <span className="text-[11px] text-fg-secondary">{a.label}</span>
            {done ? (
              <Check size={11} className="text-ok" />
            ) : running ? (
              <Loader2 size={10} className="animate-spin text-fg-tertiary" />
            ) : error ? (
              <span className="w-1.5 h-1.5 rounded-full bg-sev-critical" />
            ) : (
              <span className="w-1.5 h-1.5 rounded-full bg-fg-faint" />
            )}
          </button>
        );
      })}
    </div>
  );
}

function SheetSkeleton({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-24 px-6">
      <div className="relative mb-4">
        <span className="text-fg-faint">{icon}</span>
        <Loader2 size={14} className="absolute -bottom-1 -right-2 text-fg-secondary animate-spin" />
      </div>
      <div className="text-[14px] text-fg-secondary font-medium">{label}</div>
      <div className="mt-6 w-full max-w-md space-y-2.5">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-3 rounded-full bg-ink-elevated overflow-hidden shimmer" style={{ width: `${100 - i * 14}%` }} />
        ))}
      </div>
    </div>
  );
}

function ErrorView({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  return (
    <div className="max-w-[600px] mx-auto px-6 py-32 text-center">
      <div className="w-14 h-14 rounded-2xl bg-sev-critical/10 border border-sev-critical/30 flex items-center justify-center mx-auto mb-5">
        <Shield size={24} className="text-sev-critical" />
      </div>
      <h2 className="text-[20px] font-semibold mb-2">Analysis couldn't complete</h2>
      <p className="text-[14px] text-fg-secondary mb-6">{message || "Something went wrong."}</p>
      <button onClick={onRetry} className="btn-primary mx-auto">
        <ArrowLeft size={15} /> Back to start
      </button>
    </div>
  );
}
