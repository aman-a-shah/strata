import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { GitFork, Lock, Search, Star, Unlock, X } from "lucide-react";
import { useAuth } from "../lib/auth";
import { useStore } from "../lib/store";
import { getRepos } from "../lib/api";
import { LAYER_COLOR } from "../lib/format";
import type { GitHubRepo } from "../lib/types";
import { Spinner } from "./primitives";

export default function RepoPicker() {
  const { repoPickerOpen, setRepoPicker, user } = useAuth();
  const analyze = useStore((s) => s.analyze);
  const [repos, setRepos] = useState<GitHubRepo[] | null>(null);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!repoPickerOpen) return;
    setRepos(null);
    setError(null);
    setQ("");
    getRepos()
      .then(setRepos)
      .catch((e) => setError(e.message || "Failed to load repositories"));
  }, [repoPickerOpen]);

  const filtered = useMemo(() => {
    if (!repos) return [];
    const ql = q.toLowerCase().trim();
    if (!ql) return repos;
    return repos.filter((r) => r.full_name.toLowerCase().includes(ql) || (r.description || "").toLowerCase().includes(ql));
  }, [repos, q]);

  const pick = (r: GitHubRepo) => {
    setRepoPicker(false);
    analyze({ source: "github", url: r.full_name });
  };

  return (
    <AnimatePresence>
      {repoPickerOpen && (
        <motion.div
          className="fixed inset-0 z-[100] flex items-start justify-center p-4 sm:p-10"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setRepoPicker(false)} />
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="relative panel shadow-pop w-full max-w-[640px] max-h-[80vh] flex flex-col overflow-hidden mt-[6vh]"
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-line-subtle">
              <div>
                <div className="text-[15px] font-semibold">Your repositories</div>
                <div className="text-[12px] text-fg-tertiary">
                  Signed in as @{user?.login} · select a repo to analyze
                </div>
              </div>
              <button onClick={() => setRepoPicker(false)} className="text-fg-tertiary hover:text-fg">
                <X size={18} />
              </button>
            </div>

            <div className="px-5 py-3 border-b border-line-subtle">
              <div className="flex items-center gap-2.5 input py-2">
                <Search size={15} className="text-fg-tertiary" />
                <input
                  autoFocus
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search your repositories…"
                  className="flex-1 bg-transparent outline-none text-[14px] placeholder:text-fg-tertiary"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {error && (
                <div className="px-5 py-10 text-center text-[13.5px] text-sev-high">{error}</div>
              )}
              {!error && repos === null && (
                <div className="px-5 py-12 flex items-center justify-center gap-2 text-fg-tertiary text-[13px]">
                  <Spinner /> Loading your repositories…
                </div>
              )}
              {!error && repos !== null && filtered.length === 0 && (
                <div className="px-5 py-12 text-center text-[13px] text-fg-tertiary">No repositories match “{q}”.</div>
              )}
              <div className="divide-y divide-line-subtle">
                {filtered.map((r) => (
                  <button
                    key={r.full_name}
                    onClick={() => pick(r)}
                    className="w-full text-left px-5 py-3 hover:bg-ink-hover transition-colors flex items-center gap-3 group"
                  >
                    <span className="shrink-0 text-fg-tertiary">
                      {r.private ? <Lock size={15} className="text-sev-medium" /> : <Unlock size={15} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="text-[13.5px] font-medium truncate group-hover:text-fg">{r.full_name}</span>
                        {r.private && (
                          <span className="text-[10px] uppercase tracking-wide text-sev-medium border border-sev-medium/30 bg-sev-medium/10 rounded-pill px-1.5">
                            Private
                          </span>
                        )}
                        {r.fork && <GitFork size={11} className="text-fg-tertiary" />}
                      </span>
                      {r.description && (
                        <span className="block text-[12px] text-fg-tertiary truncate mt-0.5">{r.description}</span>
                      )}
                    </span>
                    <span className="shrink-0 flex items-center gap-3 text-[11.5px] text-fg-tertiary">
                      {r.language && (
                        <span className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full" style={{ background: LAYER_COLOR[r.language.toLowerCase()] || "#56565C" }} />
                          {r.language}
                        </span>
                      )}
                      {r.stars > 0 && (
                        <span className="flex items-center gap-1">
                          <Star size={11} /> {r.stars}
                        </span>
                      )}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
