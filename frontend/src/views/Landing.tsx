import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  Bug,
  Compass,
  Gauge,
  Layers,
  Map as MapIcon,
  Monitor,
  Package,
  Scissors,
  Shield,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { FolderGit2 } from "lucide-react";
import HeroGraph from "../components/HeroGraph";
import FigDiagrams from "../components/FigDiagrams";
import CodeDiff from "../components/CodeDiff";
import UIReview from "../components/UIReview";
import AnalyzeBar from "../components/AnalyzeBar";
import DemoCard from "../components/DemoCard";
import GitHubAuth from "../components/GitHubAuth";
import { Eyebrow, Logo } from "../components/primitives";
import { getDemos } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { DemoRepo } from "../lib/types";

const AGENTS = [
  { icon: Compass, name: "Supervisor", desc: "Plans the run before the swarm fans out — ranks hotspot files, assigns each specialist a focus, and dispatches the agents in coordinated waves.", color: "#7DCFFF" },
  { icon: MapIcon, name: "MapperAgent", desc: "Builds a live dependency graph of every service, module and data flow — and reads architecture diagrams from your README with Gemma 4 vision.", color: "#7AA2F7" },
  { icon: Bug, name: "BugHunter", desc: "Finds the defects linters miss: race conditions, unhandled rejections, null paths and logic errors that only break under load.", color: "#9D7CD8" },
  { icon: Shield, name: "VulnAgent", desc: "A full security audit — exposed secrets, injection, broken auth, OWASP Top 10 — every finding mapped to a CWE and a remediation.", color: "#E5484D" },
  { icon: Layers, name: "DebtAgent", desc: "Scores technical debt per file: god objects, circular dependencies, duplication and complexity, with remediation estimated in engineer-days.", color: "#E0AF68" },
  { icon: Scissors, name: "RefactorAgent", desc: "Turns the worst findings into concrete before/after code rewrites you can copy — not vague advice.", color: "#30A46C" },
  { icon: Monitor, name: "UXAgent", desc: "Opens the app in a real browser, screenshots it, records a scripted interaction, and reviews both with vision — 'AI slop', low contrast, weak hierarchy, jank and layout shift.", color: "#7AA2F7" },
  { icon: ShieldCheck, name: "Verifier", desc: "Adversarially cross-checks every other agent's findings — confirms the real ones, downgrades the over-rated, and drops false positives with a rationale.", color: "#30A46C" },
  { icon: Package, name: "ContextExporter", desc: "Synthesizes everything into an LLM-ready context package: Markdown, JSON, a board-ready PDF, and a blob you can paste into any model.", color: "#7DCFFF" },
];

export default function Landing({ engine }: { engine: { engine: string; model: string; connected: boolean } | null }) {
  const [demos, setDemos] = useState<DemoRepo[]>([]);
  const { user, oauthEnabled, setRepoPicker } = useAuth();
  useEffect(() => {
    getDemos().then(setDemos).catch(() => setDemos([]));
  }, []);

  return (
    <div className="min-h-screen bg-ink">
      <Nav engine={engine} />

      {/* Hero */}
      <section className="relative max-w-[1180px] mx-auto px-6 md:px-10 pt-28 md:pt-36 pb-20">
        <div className="absolute inset-0 bg-grid grad-fade pointer-events-none opacity-60" />
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[1100px] h-[620px] glow-aurora pointer-events-none" />
        {/* Reserve most of the first viewport for the hero, but leave a little
            room so the architecture map below peeks out at the bottom on load —
            a hint of the product that invites the scroll. */}
        <div className="relative min-h-[calc(100svh-330px)]">
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
            <Eyebrow className="mb-6">
              <span className="text-fg-secondary">Multi-agent</span>
              <span className="text-fg-faint">·</span>
              <span>Gemma 4 on Cerebras</span>
            </Eyebrow>
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.05 }}
            className="text-[44px] sm:text-[60px] md:text-[72px] font-bold tracking-tightest leading-[1.02] max-w-[16ch] text-balance"
          >
            <span className="text-display">Review the code your AI just wrote.</span>{" "}
            <span className="text-fg-faint">Then fix it.</span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.18 }}
            className="text-[17px] md:text-[19px] text-fg-secondary mt-6 max-w-[54ch] leading-relaxed"
          >
            The post-flight review for AI-written code. Nine specialist agents read your whole repo, find the
            bugs, vulnerabilities, debt and UI slop an AI leaves behind — then patch them and re-verify every fix.
            Seconds, not minutes, on Gemma 4 + Cerebras.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.28 }}
            className="mt-9 max-w-[680px]"
          >
            <AnalyzeBar autoFocus />
            <div className="flex items-center gap-3 mt-3 text-[12.5px] text-fg-tertiary flex-wrap">
              {user ? (
                <button onClick={() => setRepoPicker(true)} className="flex items-center gap-1.5 text-fg-secondary hover:text-fg transition-colors font-medium">
                  <FolderGit2 size={13} /> Browse your repositories
                  <span className="text-fg-faint">· incl. private</span>
                </button>
              ) : (
                <span className="flex items-center gap-2">
                  <Zap size={13} className="text-fg-faint" />
                  {oauthEnabled ? "Sign in with GitHub to analyze private repos, or paste any public repo." : "No setup. No config. Paste a repo or try a demo below."}
                </span>
              )}
            </div>
          </motion.div>
        </div>

        {/* Hero product visual — the live dependency graph, dissolving into the
            page black at its edges rather than sitting in a hard-bordered card. */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, delay: 0.35 }}
          className="relative mt-[159px]"
        >
          <div className="flex items-center justify-between px-1 pb-3 text-[12.5px] text-fg-tertiary">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#E5484D]/70" />
              <span className="w-2.5 h-2.5 rounded-full bg-[#E0B015]/60" />
              <span className="w-2.5 h-2.5 rounded-full bg-[#30A46C]/60" />
              <span className="ml-2 font-mono">strata · architecture map</span>
            </div>
            <div className="hidden sm:flex items-center gap-4 text-[11.5px] font-mono text-fg-tertiary">
              <span><span className="text-sev-critical">●</span> critical</span>
              <span><span className="text-sev-medium">●</span> coupled</span>
              <span><span className="text-fg-secondary">●</span> healthy</span>
            </div>
          </div>
          {/* The radial mask feathers the diagram + dotted grid out to transparent
              toward the edges, so it fades into the #0A0A0A background — no hard
              rectangle. Biased slightly upward so the bottom dissolves a touch more. */}
          <div
            className="h-[380px] md:h-[440px] bg-dots relative"
            style={{
              WebkitMaskImage:
                "radial-gradient(125% 118% at 50% 34%, #000 44%, rgba(0,0,0,0.5) 72%, transparent 100%)",
              maskImage:
                "radial-gradient(125% 118% at 50% 34%, #000 44%, rgba(0,0,0,0.5) 72%, transparent 100%)",
            }}
          >
            <HeroGraph />
          </div>
        </motion.div>

        {/* Stat strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-px mt-12 bg-line-subtle border border-line-subtle rounded-card overflow-hidden">
          {[
            ["9", "specialist agents, in parallel"],
            ["find → fix", "review, patch & re-verify"],
            ["~2,000", "tokens/sec per stream on Cerebras"],
            ["1-click", "PR or downloadable patch"],
          ].map(([n, l]) => (
            <div key={l} className="bg-ink-card px-5 py-6">
              <div className="text-[28px] font-bold tracking-tighter text-display">{n}</div>
              <div className="text-[12.5px] text-fg-tertiary mt-1">{l}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Principles — isometric spec-sheet diagrams */}
      <FigDiagrams />

      {/* Demos */}
      <section className="max-w-[1180px] mx-auto px-6 md:px-10 py-16 border-t border-line-subtle">
        <div className="flex items-end justify-between mb-7">
          <div>
            <Eyebrow className="mb-3">Try it now</Eyebrow>
            <h2 className="text-[26px] md:text-[32px] font-bold tracking-tighter text-display">Run a demo in one click</h2>
          </div>
          <p className="hidden md:block text-[14px] text-fg-secondary max-w-[40ch] text-right">
            Start with the seeded disaster repo for a dramatic result, or analyze a real
            open-source project live.
          </p>
        </div>
        <div className="grid md:grid-cols-3 gap-4">
          {demos.map((d) => (
            <DemoCard key={d.id} demo={d} />
          ))}
        </div>
      </section>

      {/* The six agents */}
      <section className="max-w-[1180px] mx-auto px-6 md:px-10 py-20 border-t border-line-subtle">
        <div className="grid md:grid-cols-[40%_60%] gap-8 mb-14">
          <div>
            <Eyebrow className="mb-3">The swarm</Eyebrow>
            <h2 className="text-[30px] md:text-[40px] font-bold tracking-tighter leading-[1.08]">
              <span className="text-display">One agent can't hold a whole codebase.</span>{" "}
              <span className="text-fg-faint">A coordinated swarm can.</span>
            </h2>
          </div>
          <p className="text-[16px] text-fg-secondary leading-relaxed self-end">
            No single model can reason across architecture, security, bugs, debt and design at once. A Supervisor
            plans the run and dispatches nine specialists in waves; a Verifier cross-checks their findings — an
            orchestration that's only responsive at Cerebras inference speed.
          </p>
        </div>
        {/* Blend the grid into the page the same way as the hero map: the cells
            sit on the page background (no solid lighter panel), leaving only a
            faint hairline grid + content, and a radial mask dissolves the whole
            block into black toward the edges for a smooth transition. */}
        <div
          className="grid sm:grid-cols-2 lg:grid-cols-3 gap-px bg-line-subtle rounded-card overflow-hidden"
          style={{
            WebkitMaskImage:
              "radial-gradient(120% 125% at 50% 42%, #000 52%, rgba(0,0,0,0.4) 84%, transparent 100%)",
            maskImage:
              "radial-gradient(120% 125% at 50% 42%, #000 52%, rgba(0,0,0,0.4) 84%, transparent 100%)",
          }}
        >
          {AGENTS.map((a) => (
            <div key={a.name} className="bg-ink p-6 hover:bg-ink-hover transition-colors duration-150 group">
              {/* monotone, borderless logo — just the mark */}
              <div className="mb-4 text-fg-secondary group-hover:text-fg transition-colors duration-150">
                <a.icon size={22} strokeWidth={0.83} />
              </div>
              <div className="text-[15px] font-semibold mb-2">{a.name}</div>
              <p className="text-[13.5px] text-fg-secondary leading-relaxed">{a.desc}</p>
            </div>
          ))}
          {/* Outcome tile — spans the full row so the nine agent cards tile
              cleanly with no orphaned gray cells, and frames what the swarm
              produces: one synthesized, verified result. */}
          <div className="bg-ink p-6 flex items-center gap-4 col-span-full relative overflow-hidden group">
            <div className="absolute inset-0 glow-soft opacity-60 pointer-events-none" />
            <div className="shrink-0 relative">
              <Logo withWord={false} size={30} />
            </div>
            <div className="relative">
              <div className="text-[15px] font-semibold mb-1.5">Nine agents → one verified report</div>
              <p className="text-[13.5px] text-fg-secondary leading-relaxed max-w-[60ch]">
                Every agent streams into a single synthesized result — one composite health score, a live
                dependency graph, refactor diffs, an interface review and a paste-anywhere context export.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* From finding to patch — side-by-side code diff */}
      <CodeDiff />

      {/* From screenshot to fix — annotated UI review */}
      <UIReview />

      {/* Speed */}
      <section className="max-w-[1180px] mx-auto px-6 md:px-10 py-20 border-t border-line-subtle">
        <div className="grid md:grid-cols-[40%_60%] gap-8 items-center">
          <div>
            <Eyebrow className="mb-3">
              <Gauge size={13} /> Why Cerebras
            </Eyebrow>
            <h2 className="text-[30px] md:text-[40px] font-bold tracking-tighter leading-[1.08]">
              <span className="text-display">Multi-agent only works</span>{" "}
              <span className="text-fg-faint">when it's instant.</span>
            </h2>
            <p className="text-[15px] text-fg-secondary mt-5 leading-relaxed">
              A nine-agent swarm with a planning step and an adversarial verification pass on GPU infrastructure
              takes minutes — unusable. Cerebras runs Gemma 4 at ~2,000 tokens/sec per stream with sub-400ms
              time-to-first-token, so the swarm tops ~12,000 tok/s aggregate and finishes in seconds.
            </p>
          </div>
          <div className="fade-card p-6 pb-9">
            <div className="space-y-5">
              <SpeedRow label="Cerebras · 9-agent swarm" value="seconds" pct={100} color="#30A46C" big />
              <SpeedRow label="GPU baseline · sequential" value="~18 min" pct={9} color="#E5484D" />
            </div>
            <div className="grid grid-cols-3 gap-4 mt-7 pt-6 border-t border-line-subtle">
              {[
                ["~2,000", "tok/sec"],
                ["<400ms", "to first token"],
                ["20–100×", "faster end-to-end"],
              ].map(([n, l]) => (
                <div key={l}>
                  <div className="text-[20px] font-bold tracking-tighter">{n}</div>
                  <div className="text-[11.5px] text-fg-tertiary">{l}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <Footer engine={engine} />
    </div>
  );
}

function SpeedRow({ label, value, pct, color, big }: { label: string; value: string; pct: number; color: string; big?: boolean }) {
  return (
    <div>
      <div className="flex justify-between items-baseline mb-2">
        <span className="text-[13px] text-fg-secondary">{label}</span>
        <span className={`font-bold tabular-nums ${big ? "text-[18px]" : "text-[15px] text-fg-secondary"}`} style={big ? { color } : undefined}>
          {value}
        </span>
      </div>
      <div className="h-[3px] rounded-full bg-ink-elevated overflow-hidden">
        <motion.div
          initial={{ width: 0 }}
          whileInView={{ width: `${pct}%` }}
          viewport={{ once: true }}
          transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
          className="h-full rounded-full"
          style={{ background: color }}
        />
      </div>
    </div>
  );
}

function Nav({ engine }: { engine: { engine: string; connected: boolean } | null }) {
  return (
    <nav className="fixed top-0 inset-x-0 z-50 glass border-b border-line-subtle">
      <div className="max-w-[1180px] mx-auto px-6 md:px-10 h-14 flex items-center justify-between">
        <Logo />
        <div className="flex items-center gap-3">
          <EngineBadge engine={engine} />
          <GitHubAuth />
        </div>
      </div>
    </nav>
  );
}

export function EngineBadge({ engine }: { engine: { engine: string; connected: boolean } | null }) {
  const live = engine?.connected;
  return (
    <div className="flex items-center gap-1.5 text-[12px] font-medium px-2.5 py-1 rounded-pill border border-line-subtle bg-ink-card">
      <span className={`w-1.5 h-1.5 rounded-full ${live ? "bg-ok animate-pulse-ring" : "bg-fg-tertiary"}`} />
      <span className={live ? "text-fg-secondary" : "text-fg-tertiary"}>
        {live ? "Cerebras · Gemma 4 live" : "Demo engine"}
      </span>
    </div>
  );
}

function Footer({ engine }: { engine: { engine: string; model: string; connected: boolean } | null }) {
  return (
    <footer className="border-t border-line-subtle">
      <div className="max-w-[1180px] mx-auto px-6 md:px-10 py-10 flex flex-col sm:flex-row items-center justify-between gap-4">
        <Logo />
        <div className="text-[12.5px] text-fg-tertiary text-center sm:text-right">
          Built for the Cerebras × Google DeepMind Gemma 4 Hackathon.
          <br className="hidden sm:block" />
          Powered by {engine?.model || "gemma-4-31b"} on Cerebras.
        </div>
      </div>
    </footer>
  );
}
