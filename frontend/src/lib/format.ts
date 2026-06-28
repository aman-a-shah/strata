import type { Severity } from "./types";

export const SEVERITY_META: Record<Severity, { label: string; color: string; bg: string; dot: string }> = {
  critical: { label: "Critical", color: "#E5484D", bg: "rgba(229,72,77,0.13)", dot: "#E5484D" },
  high: { label: "High", color: "#F76B15", bg: "rgba(247,107,21,0.13)", dot: "#F76B15" },
  medium: { label: "Medium", color: "#E0B015", bg: "rgba(224,176,21,0.13)", dot: "#E0B015" },
  low: { label: "Low", color: "#9A9AA2", bg: "rgba(154,154,162,0.12)", dot: "#9A9AA2" },
  info: { label: "Info", color: "#4C8DF5", bg: "rgba(76,141,245,0.13)", dot: "#4C8DF5" },
};

export const SEVERITY_ORDER: Severity[] = ["critical", "high", "medium", "low", "info"];

export const LAYER_COLOR: Record<string, string> = {
  frontend: "#7AA2F7",
  backend: "#9D7CD8",
  database: "#30A46C",
  infra: "#E0AF68",
  shared: "#7DCFFF",
  external: "#56565C",
  test: "#56565C",
};

export const HEALTH_COLOR = (n: number) => (n >= 80 ? "#30A46C" : n >= 60 ? "#E0B015" : n >= 40 ? "#F76B15" : "#E5484D");

export const NODE_HEALTH_COLOR: Record<string, string> = {
  healthy: "#3A8E63",
  moderate: "#E0B015",
  critical: "#E5484D",
};

export function gradeColor(grade: string): string {
  return { A: "#30A46C", B: "#5BB98B", C: "#E0B015", D: "#F76B15", F: "#E5484D" }[grade] || "#8A8A8E";
}

// Desaturated, low-key grade hues for the typographic grade lockup — they
// read as a quiet tint against the near-black UI rather than a loud chip.
export function gradeColorSoft(grade: string): string {
  return { A: "#74C69D", B: "#9DC9AF", C: "#D8BE7A", D: "#D79A74", F: "#D4878A" }[grade] || "#9A9AA2";
}

export function fmtNum(n: number): string {
  return n.toLocaleString("en-US");
}

export function fmtTps(n: number): string {
  return `${Math.round(n).toLocaleString("en-US")}`;
}

export function fmtMs(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)}s`;
}

export function effortLabel(e: string): string {
  return { small: "Small · <2h", medium: "Medium · 2–8h", large: "Large · 1–3d" }[e] || e;
}

export function shortPath(p?: string | null): string {
  if (!p) return "";
  const parts = p.split("/");
  return parts.length > 3 ? "…/" + parts.slice(-2).join("/") : p;
}

export const DIMENSION_BLURB: Record<string, string> = {
  architecture: "Module structure, coupling & dependency cycles",
  security: "Secrets, injection & OWASP exposure",
  bugs: "Correctness defects beyond the linter",
  debt: "Complexity, duplication & god objects",
  dependencies: "Known CVEs in pinned versions",
  maintainability: "How easily the code can evolve",
};
