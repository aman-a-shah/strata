// Mirrors backend/strata/models.py — keep in sync.

export type Severity = "critical" | "high" | "medium" | "low" | "info";
export type AgentName =
  | "orchestrator"
  | "supervisor"
  | "mapper"
  | "bughunter"
  | "vuln"
  | "debt"
  | "refactor"
  | "ux"
  | "verifier"
  | "exporter";
export type AgentState = "queued" | "running" | "streaming" | "done" | "error";
export type Effort = "small" | "medium" | "large";
export type NodeHealth = "healthy" | "moderate" | "critical";
export type Layer = "frontend" | "backend" | "database" | "infra" | "shared" | "external" | "test";

export interface Finding {
  id: string;
  agent: AgentName;
  category: string;
  title: string;
  description: string;
  severity: Severity;
  file?: string | null;
  line_start?: number | null;
  line_end?: number | null;
  code_snippet?: string | null;
  suggestion?: string | null;
  confidence: number;
  cwe?: string | null;
  cve?: string | null;
  owasp?: string | null;
  effort?: Effort | null;
  impact: string[];
  tags: string[];
  source: "static" | "agent";
  verified?: boolean | null;
  verdict?: string | null;
  verify_note?: string | null;
}

export interface RefactorSuggestion {
  id: string;
  title: string;
  file?: string | null;
  language: string;
  rationale: string;
  before_code: string;
  after_code: string;
  effort: Effort;
  impact: string[];
  loc_reduction: number;
  test_suggestion?: string | null;
  related_finding_ids: string[];
}

export interface UIRegion {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface UIFinding {
  id: string;
  title: string;
  category: string;
  severity: Severity;
  description: string;
  suggestion: string;
  confidence: number;
  screenshot_id?: string | null;
  region?: UIRegion | null;
}

export interface UIScreenshot {
  id: string;
  label: string;
  route: string;
  viewport: "desktop" | "mobile";
  width: number;
  height: number;
  data_uri: string;
  findings: UIFinding[];
}

export interface UIRecording {
  id: string;
  label: string;
  route: string;
  script: string[];
  frames: string[];
  fps: number;
  duration_ms: number;
  summary: string;
  findings: UIFinding[];
  captured: boolean;
}

export interface InterfaceReport {
  has_interface: boolean;
  framework?: string | null;
  capture_method: "live" | "repo-image" | "simulated" | "none";
  served_url?: string | null;
  score: number;
  grade: string;
  summary: string;
  screenshots: UIScreenshot[];
  recording?: UIRecording | null;
  finding_count: number;
  notes?: string | null;
}

export interface GraphMetrics {
  loc: number;
  complexity: number;
  fan_in: number;
  fan_out: number;
  churn: number;
  owners: number;
  findings: number;
}

export interface GraphNode {
  id: string;
  label: string;
  path: string;
  type: string;
  layer: Layer;
  health: NodeHealth;
  metrics: GraphMetrics;
  summary?: string | null;
  is_god_object: boolean;
  in_cycle: boolean;
}

export interface GraphEdge {
  source: string;
  target: string;
  type: string;
  weight: number;
  in_cycle: boolean;
}

export interface ArchitectureGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  cycles: string[][];
  layers: string[];
  summary?: string | null;
  data_flows: string[];
  diagram_data_uri?: string | null;
  diagram_name?: string | null;
  diagram_insight?: string | null;
}

export interface DebtItem {
  file: string;
  loc: number;
  complexity: number;
  debt_score: number;
  classification: string[];
  remediation_days: number;
  summary?: string | null;
}

export interface DependencyRisk {
  name: string;
  version?: string | null;
  ecosystem: string;
  severity: Severity;
  cve?: string | null;
  advisory?: string | null;
  fixed_in?: string | null;
  direct: boolean;
}

export interface DimensionScore {
  key: string;
  label: string;
  score: number;
  findings: number;
  summary?: string | null;
}

export interface HealthScore {
  overall: number;
  grade: string;
  dimensions: DimensionScore[];
  headline?: string | null;
}

export interface ContextExport {
  codebase_summary: string;
  architecture_overview: string;
  critical_issues: Record<string, any>[];
  debt_heatmap: Record<string, any>[];
  refactor_roadmap: Record<string, any>[];
  knowledge_gaps: string[];
  onboarding_guide: string;
  llm_context_blob: string;
  remediation_report: string;
  remediation_strategy: string;
}

export interface LanguageStat {
  language: string;
  files: number;
  loc: number;
  pct: number;
}

export interface CodebaseMeta {
  id: string;
  name: string;
  source: string;
  url?: string | null;
  description?: string | null;
  total_loc: number;
  file_count: number;
  languages: LanguageStat[];
  primary_language?: string | null;
  has_images: boolean;
  image_count: number;
  entrypoints: string[];
}

export interface AgentStatus {
  agent: AgentName;
  label: string;
  icon: string;
  state: AgentState;
  message: string;
  progress: number;
  findings: number;
  tokens: number;
  tokens_per_sec: number;
  duration_ms: number;
}

export interface SpeedComparison {
  cerebras_ms: number;
  cerebras_tps: number;
  total_tokens: number;
  agent_calls: number;
  gpu_baseline_ms: number;
  gpu_baseline_tps: number;
  gpu_measured: boolean;
  speedup: number;
  engine: "cerebras" | "simulation";
  model: string;
  ttft_ms: number;
  aggregate_tps: number;
  wall_ms: number;
}

export interface PlanStep {
  agent: AgentName;
  focus: string;
  files: string[];
}

export interface AnalysisPlan {
  summary: string;
  hotspots: string[];
  steps: PlanStep[];
}

export type AgentMessageKind = "plan" | "handoff" | "escalate" | "verify" | "info";

export interface AgentMessage {
  id: string;
  sender: AgentName;
  recipient?: AgentName | null;
  kind: AgentMessageKind;
  text: string;
  ref_id?: string | null;
  ts: number;
}

export interface RaceLane {
  id: "cerebras" | "gpu";
  provider: string;
  model: string;
  hardware: string;
  ttft_ms: number;
  duration_ms: number;
  tokens: number;
  tokens_per_sec: number;
  done: boolean;
  simulated: boolean;
  error?: string | null;
}

export interface RaceResult {
  prompt_label: string;
  lanes: RaceLane[];
  speedup: number;
  ttft_speedup: number;
}

export type FixStatus = "proposed" | "applied" | "verified" | "failed";

export interface Fix {
  id: string;
  finding_id?: string | null;
  title: string;
  file: string;
  language: string;
  strategy: "replace_span" | "full_file";
  original_code: string;
  new_code: string;
  explanation: string;
  line_start?: number | null;
  line_end?: number | null;
  confidence: number;
  status: FixStatus;
  note?: string | null;
}

export interface HealthDelta {
  before: number;
  after: number;
  grade_before: string;
  grade_after: string;
  resolved: number;
  introduced: number;
}

export interface FixResult {
  fixes: Fix[];
  applied: number;
  verified: number;
  failed: number;
  health: HealthDelta;
  patch_available: boolean;
  duration_ms: number;
}

export interface PaceTiming {
  provider: string;
  model: string;
  ttft_ms: number;
  tokens_per_sec: number;
  simulated: boolean;
}

export interface AnalysisReport {
  id: string;
  meta: CodebaseMeta;
  health: HealthScore;
  graph: ArchitectureGraph;
  findings: Finding[];
  refactors: RefactorSuggestion[];
  debt: DebtItem[];
  dependencies: DependencyRisk[];
  ui: InterfaceReport;
  context: ContextExport;
  agents: AgentStatus[];
  speed: SpeedComparison;
  plan: AnalysisPlan;
  messages: AgentMessage[];
  created_at: string;
  duration_ms: number;
}

export type WSEventType =
  | "analysis_started"
  | "ingestion"
  | "plan"
  | "agent_update"
  | "agent_message"
  | "handoff"
  | "finding"
  | "graph"
  | "health"
  | "refactor"
  | "verify"
  | "ui_screenshot"
  | "ui_finding"
  | "ui_recording"
  | "ui"
  | "speed"
  | "log"
  | "analysis_complete"
  | "error"
  | "race_started"
  | "race_token"
  | "race_done"
  | "pace"
  | "fix_started"
  | "fix_proposed"
  | "fix_applied"
  | "fix_verified"
  | "fix_failed"
  | "health_delta"
  | "fix_complete";

export interface WSEvent {
  type: WSEventType;
  data: any;
  ts: number;
}

export interface GitHubUser {
  login: string;
  name: string;
  avatar_url: string;
}

export interface GitHubRepo {
  full_name: string;
  name: string;
  private: boolean;
  description: string | null;
  language: string | null;
  default_branch: string | null;
  updated_at: string | null;
  stars: number;
  fork: boolean;
  html_url: string | null;
}

export interface DemoRepo {
  id: string;
  name: string;
  tagline: string;
  description: string;
  kind: "local" | "github";
  source: string;
  language: string;
  expected_grade: string;
  highlights: string[];
  has_image: boolean;
}
