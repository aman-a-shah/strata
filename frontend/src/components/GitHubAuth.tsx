import { useEffect, useRef, useState } from "react";
import { ChevronDown, Github, LogOut, FolderGit2 } from "lucide-react";
import { useAuth } from "../lib/auth";
import { Spinner } from "./primitives";

export default function GitHubAuth() {
  const { user, oauthEnabled, signingIn, signIn, logout, setRepoPicker } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  if (!user) {
    if (!oauthEnabled) {
      return (
        <a
          href="https://github.com"
          target="_blank"
          rel="noreferrer"
          className="hidden sm:flex items-center gap-1.5 text-[13.5px] text-fg-secondary hover:text-fg transition-colors"
        >
          <Github size={15} /> GitHub
        </a>
      );
    }
    return (
      <button onClick={signIn} disabled={signingIn} className="btn-outline px-3 py-1.5 text-[13px] disabled:opacity-70">
        {signingIn ? <Spinner /> : <Github size={15} />}
        {signingIn ? "Waiting for GitHub…" : "Sign in with GitHub"}
      </button>
    );
  }

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-pill border border-line-subtle hover:border-line bg-ink-card transition-colors"
      >
        {user.avatar_url ? (
          <img src={user.avatar_url} alt="" className="w-6 h-6 rounded-full" />
        ) : (
          <span className="w-6 h-6 rounded-full bg-ink-elevated flex items-center justify-center">
            <Github size={13} />
          </span>
        )}
        <span className="text-[13px] font-medium max-w-[110px] truncate hidden sm:block">{user.name || user.login}</span>
        <ChevronDown size={13} className="text-fg-tertiary" />
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-56 panel shadow-pop py-1.5 z-50 animate-fade-in">
          <div className="px-3 py-2 border-b border-line-subtle">
            <div className="text-[13px] font-medium truncate">{user.name || user.login}</div>
            <div className="text-[11.5px] text-fg-tertiary truncate">@{user.login}</div>
          </div>
          <button
            onClick={() => {
              setOpen(false);
              setRepoPicker(true);
            }}
            className="w-full text-left px-3 py-2 text-[13px] text-fg-secondary hover:text-fg hover:bg-ink-hover flex items-center gap-2.5 transition-colors"
          >
            <FolderGit2 size={15} /> Your repositories
          </button>
          <button
            onClick={() => {
              setOpen(false);
              logout();
            }}
            className="w-full text-left px-3 py-2 text-[13px] text-fg-secondary hover:text-fg hover:bg-ink-hover flex items-center gap-2.5 transition-colors"
          >
            <LogOut size={15} /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
