export const ANALYSIS_REQUESTED_TYPE = "analysis.requested" as const;
export const ANALYSIS_REQUESTED_VERSION = 1;

export const ANALYSIS_PROVIDERS = ["github", "gitlab", "bitbucket"] as const;
export type AnalysisProvider = (typeof ANALYSIS_PROVIDERS)[number];

export const ANALYSIS_TRIGGERS = ["manual", "project_created", "push", "pull_request"] as const;
export type AnalysisTrigger = (typeof ANALYSIS_TRIGGERS)[number];

export const ANALYSIS_TYPES = ["full", "security", "quality"] as const;
export type AnalysisType = (typeof ANALYSIS_TYPES)[number];

export const ANALYSIS_RUN_STATUSES = [
  "queued",
  "running",
  "completed",
  "failed",
  "cancelled",
] as const;
export type AnalysisRunStatus = (typeof ANALYSIS_RUN_STATUSES)[number];

export const ACCESS_KIND_INSTALLATION_TOKEN = "installation_token" as const;

export type InstallationTokenAccess = {
  kind: typeof ACCESS_KIND_INSTALLATION_TOKEN;
  token: string;
  expires_at: string;
};

export type AnalysisRequestedPayload = {
  analysis_run_id: string;
  org_id: string;
  project_id: string;
  repository_id: string;
  provider: AnalysisProvider;
  repo_full_name: string;
  clone_url: string;
  default_branch: string;
  commit_sha: string;
  ref: string;
  trigger: AnalysisTrigger;
  analysis_type: AnalysisType;
  requested_analyzers: string[];
  installation_id: number;
  access: InstallationTokenAccess;
};

export type AnalysisRequestedEvent = {
  event_id: string;
  type: typeof ANALYSIS_REQUESTED_TYPE;
  version: typeof ANALYSIS_REQUESTED_VERSION;
  occurred_at: string;
  org_id: string;
  project_id: string;
  actor_user_id?: string;
  correlation_id: string;
  payload: AnalysisRequestedPayload;
};

export type FindingRow = {
  id: string;
  analysis_run_id: string;
  severity: "critical" | "high" | "medium" | "low" | "info";
  title: string;
  description: string;
  file_path: string;
  start_line: number | null;
  end_line: number | null;
  recommendation: string | null;
  category: string;
  rule_id: string;
  cwe: string | null;
  evidence: string | null;
  trace: string[] | null;
};

export type ProjectSummaryRow = {
  id: string;
  analysis_run_id: string;
  scope: string;
  target_path: string;
  summary: string;
};
