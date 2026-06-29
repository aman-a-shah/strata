import type { DemoRepo, GitHubRepo, GitHubUser, WSEvent } from "./types";

const API = "/api";

export interface MeResponse {
  authenticated: boolean;
  oauth_enabled: boolean;
  user?: GitHubUser;
}

export async function getMe(): Promise<MeResponse> {
  const r = await fetch(`${API}/auth/me`, { credentials: "same-origin" });
  return r.json();
}

export async function logout(): Promise<void> {
  await fetch(`${API}/auth/logout`, { method: "POST", credentials: "same-origin" });
}

export const githubLoginUrl = `${API}/auth/github/login`;

export async function getRepos(q = ""): Promise<GitHubRepo[]> {
  const r = await fetch(`${API}/github/repos?q=${encodeURIComponent(q)}`, { credentials: "same-origin" });
  if (r.status === 401) throw new Error("Not signed in");
  if (!r.ok) throw new Error("Failed to load repositories");
  const data = await r.json();
  return data.repos;
}

export async function getHealth(): Promise<{
  engine: "cerebras" | "simulation";
  model: string;
  cerebras_connected: boolean;
  version: string;
}> {
  const r = await fetch(`${API}/health`);
  return r.json();
}

export async function getDemos(): Promise<DemoRepo[]> {
  const r = await fetch(`${API}/demos`);
  const data = await r.json();
  return data.demos;
}

export async function uploadZip(file: File): Promise<{ upload_id: string; name: string }> {
  const form = new FormData();
  form.append("file", file);
  const r = await fetch(`${API}/upload`, { method: "POST", body: form });
  if (!r.ok) throw new Error(`Upload failed (${r.status})`);
  return r.json();
}

export type AnalyzeSpec =
  | { source: "demo"; demo_id: string }
  | { source: "github"; url: string }
  | { source: "local"; path: string }
  | { source: "upload"; upload_id: string };

/** Open a streaming analysis. Returns a handle with a close() method. */
export function startAnalysis(spec: AnalyzeSpec, onEvent: (e: WSEvent) => void): { close: () => void } {
  const proto = window.location.protocol === "https:" ? "wss" : "ws";
  const ws = new WebSocket(`${proto}://${window.location.host}${API}/ws`);
  let closed = false;

  ws.onopen = () => ws.send(JSON.stringify({ action: "analyze", ...spec }));
  ws.onmessage = (msg) => {
    try {
      onEvent(JSON.parse(msg.data) as WSEvent);
    } catch {
      /* ignore malformed frame */
    }
  };
  ws.onerror = () => {
    if (!closed) onEvent({ type: "error", data: { message: "Connection error. Is the backend running?" }, ts: 0 });
  };
  return {
    close: () => {
      closed = true;
      try {
        ws.close();
      } catch {
        /* noop */
      }
    },
  };
}

/** Open the live head-to-head race (Cerebras vs GPU). Streams race_* events. */
export function startRace(onEvent: (e: WSEvent) => void): { close: () => void } {
  const proto = window.location.protocol === "https:" ? "wss" : "ws";
  const ws = new WebSocket(`${proto}://${window.location.host}${API}/ws/race`);
  let closed = false;
  ws.onopen = () => ws.send(JSON.stringify({ action: "race" }));
  ws.onmessage = (msg) => {
    try {
      onEvent(JSON.parse(msg.data) as WSEvent);
    } catch {
      /* ignore malformed frame */
    }
  };
  ws.onerror = () => {
    if (!closed) onEvent({ type: "error", data: { message: "Race connection error." }, ts: 0 });
  };
  return {
    close: () => {
      closed = true;
      try {
        ws.close();
      } catch {
        /* noop */
      }
    },
  };
}

/** Open the Fix engine stream (propose → apply → re-verify). */
export function startFix(reportId: string, onEvent: (e: WSEvent) => void): { close: () => void } {
  const proto = window.location.protocol === "https:" ? "wss" : "ws";
  const ws = new WebSocket(`${proto}://${window.location.host}${API}/ws/fix`);
  let closed = false;
  ws.onopen = () => ws.send(JSON.stringify({ report_id: reportId }));
  ws.onmessage = (msg) => {
    try {
      onEvent(JSON.parse(msg.data) as WSEvent);
    } catch {
      /* ignore malformed frame */
    }
  };
  ws.onerror = () => {
    if (!closed) onEvent({ type: "error", data: { message: "Fix connection error." }, ts: 0 });
  };
  return {
    close: () => {
      closed = true;
      try {
        ws.close();
      } catch {
        /* noop */
      }
    },
  };
}

export const patchUrl = (reportId: string) => `${API}/report/${reportId}/patch`;

/** Open a GitHub PR applying the fixes. Throws with a helpful message on failure. */
export async function openPullRequest(reportId: string): Promise<string> {
  const r = await fetch(`${API}/report/${reportId}/pr`, { method: "POST", credentials: "same-origin" });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.detail || "Could not open a pull request.");
  return data.url as string;
}

export type ApplyMode = "write" | "commit" | "pr";

export interface ApplyLocalResult {
  path: string;
  branch: string | null;
  vcs: "git" | "none";
  has_remote: boolean;
  in_place: boolean;
  base_branch: string | null;
  files: string[];
  // ship status (present for commit / pr modes)
  committed: boolean;
  commit_sha: string | null;
  pushed: boolean;
  remote_url: string | null;
  push_error: string | null;
  pr_url: string | null;
  compare_url: string | null;
  pr_error: string | null;
}

/** Materialize the verified fixes into a real git checkout.
 *  - "write"  → uncommitted changes on a new branch (review-only)
 *  - "commit" → write + a real local commit (default)
 *  - "pr"     → write + commit + push + open a PR on the actual repo
 * Throws with a helpful message on failure. */
export async function applyLocal(
  reportId: string,
  mode: ApplyMode = "commit",
): Promise<ApplyLocalResult> {
  const r = await fetch(`${API}/report/${reportId}/apply-local`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.detail || "Could not write fixes to a local copy.");
  return data as ApplyLocalResult;
}

export const exportUrls = (reportId: string) => ({
  markdown: `${API}/report/${reportId}/markdown`,
  json: `${API}/report/${reportId}/json`,
  pdf: `${API}/report/${reportId}/pdf`,
});

export async function getBlob(reportId: string): Promise<string> {
  const r = await fetch(`${API}/report/${reportId}/blob`);
  const data = await r.json();
  return data.blob;
}

export const demoImageUrl = (demoId: string) => `${API}/demos/${demoId}/image`;
