import { create } from "zustand";
import { getMe, githubLoginUrl, logout as apiLogout } from "./api";
import type { GitHubUser } from "./types";

interface AuthState {
  user: GitHubUser | null;
  oauthEnabled: boolean;
  loaded: boolean;
  signingIn: boolean;
  repoPickerOpen: boolean;
  setRepoPicker: (open: boolean) => void;
  refresh: () => Promise<void>;
  signIn: () => void;
  logout: () => Promise<void>;
}

export const useAuth = create<AuthState>((set, get) => ({
  user: null,
  oauthEnabled: false,
  loaded: false,
  signingIn: false,
  repoPickerOpen: false,
  setRepoPicker: (open) => set({ repoPickerOpen: open }),
  refresh: async () => {
    try {
      const me = await getMe();
      set({ user: me.authenticated ? me.user ?? null : null, oauthEnabled: me.oauth_enabled, loaded: true });
    } catch {
      set({ loaded: true });
    }
  },
  // In-app popup OAuth (like "Sign in with Google"): a small window handles the
  // GitHub consent, then postMessages the result back and closes itself.
  signIn: () => {
    const w = 600;
    const h = 720;
    const left = window.screenX + Math.max(0, (window.outerWidth - w) / 2);
    const top = window.screenY + Math.max(0, (window.outerHeight - h) / 2);
    const popup = window.open(
      githubLoginUrl,
      "strata-github-oauth",
      `width=${w},height=${h},left=${left},top=${top}`,
    );
    if (!popup) {
      // Popup blocked — fall back to a full-page redirect.
      window.location.href = githubLoginUrl;
      return;
    }
    set({ signingIn: true });

    const cleanup = () => {
      set({ signingIn: false });
      window.clearInterval(timer);
      window.removeEventListener("message", onMessage);
    };
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      if (!e.data || e.data.source !== "strata-auth") return;
      cleanup();
      try { popup.close(); } catch { /* noop */ }
      if (e.data.status === "ok") {
        get().refresh().then(() => get().setRepoPicker(true));
      }
    };
    const timer = window.setInterval(() => {
      if (popup.closed) cleanup();
    }, 500);
    window.addEventListener("message", onMessage);
  },
  logout: async () => {
    await apiLogout();
    set({ user: null });
  },
}));
