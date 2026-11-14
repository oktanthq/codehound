import { WorkerError } from "./errors.js";
import {
  ACCESS_KIND_INSTALLATION_TOKEN,
  ANALYSIS_PROVIDERS,
  ANALYSIS_REQUESTED_TYPE,
  ANALYSIS_REQUESTED_VERSION,
  ANALYSIS_TRIGGERS,
  ANALYSIS_TYPES,
  type AnalysisRequestedEvent,
  type AnalysisRequestedPayload,
  type AnalysisProvider,
  type AnalysisTrigger,
  type AnalysisType,
  type InstallationTokenAccess,
} from "./types.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COMMIT_SHA_PATTERN = /^[0-9a-f]{7,40}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function asString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new WorkerError(`Missing or invalid ${field}`, "invalid_message");
  }
  return value.trim();
}

function asUuid(value: unknown, field: string): string {
  const text = asString(value, field);
  if (!UUID_PATTERN.test(text)) {
    throw new WorkerError(`${field} must be a UUID`, "invalid_message");
  }
  return text.toLowerCase();
}

function asIsoDate(value: unknown, field: string): string {
  const text = asString(value, field);
  const ms = Date.parse(text);
  if (Number.isNaN(ms)) {
    throw new WorkerError(`${field} must be an ISO-8601 timestamp`, "invalid_message");
  }
  return text;
}

function asEnum<T extends string>(value: unknown, field: string, allowed: readonly T[]): T {
  const text = asString(value, field);
  if (!allowed.includes(text as T)) {
    throw new WorkerError(`${field} must be one of ${allowed.join(", ")}`, "invalid_message");
  }
  return text as T;
}

function asStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new WorkerError(`${field} must be an array of strings`, "invalid_message");
  }
  return value.map((item) => item.trim()).filter((item) => item.length > 0);
}

function asInstallationId(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    throw new WorkerError("payload.installation_id must be a positive integer", "invalid_message");
  }
  return value;
}

function asCommitSha(value: unknown, field: string): string {
  const text = asString(value, field).toLowerCase();
  if (!COMMIT_SHA_PATTERN.test(text)) {
    throw new WorkerError(`${field} must be a git commit SHA`, "invalid_message");
  }
  return text;
}

function parseAccess(value: unknown): InstallationTokenAccess {
  if (!isRecord(value)) {
    throw new WorkerError("payload.access is required", "invalid_message");
  }
  const kind = asString(value.kind, "payload.access.kind");
  if (kind !== ACCESS_KIND_INSTALLATION_TOKEN) {
    throw new WorkerError(
      `payload.access.kind must be ${ACCESS_KIND_INSTALLATION_TOKEN}`,
      "invalid_message",
    );
  }
  return {
    kind: ACCESS_KIND_INSTALLATION_TOKEN,
    token: asString(value.token, "payload.access.token"),
    expires_at: asIsoDate(value.expires_at, "payload.access.expires_at"),
  };
}

function parsePayload(value: unknown): AnalysisRequestedPayload {
  if (!isRecord(value)) {
    throw new WorkerError("payload is required", "invalid_message");
  }
  return {
    analysis_run_id: asUuid(value.analysis_run_id, "payload.analysis_run_id"),
    org_id: asUuid(value.org_id, "payload.org_id"),
    project_id: asUuid(value.project_id, "payload.project_id"),
    repository_id: asUuid(value.repository_id, "payload.repository_id"),
    provider: asEnum<AnalysisProvider>(value.provider, "payload.provider", ANALYSIS_PROVIDERS),
    repo_full_name: asString(value.repo_full_name, "payload.repo_full_name"),
    clone_url: asString(value.clone_url, "payload.clone_url"),
    default_branch: asString(value.default_branch, "payload.default_branch"),
    commit_sha: asCommitSha(value.commit_sha, "payload.commit_sha"),
    ref: asString(value.ref, "payload.ref"),
    trigger: asEnum<AnalysisTrigger>(value.trigger, "payload.trigger", ANALYSIS_TRIGGERS),
    analysis_type: asEnum<AnalysisType>(
      value.analysis_type,
      "payload.analysis_type",
      ANALYSIS_TYPES,
    ),
    requested_analyzers: asStringArray(value.requested_analyzers, "payload.requested_analyzers"),
    installation_id: asInstallationId(value.installation_id),
    access: parseAccess(value.access),
  };
}

export function peekAnalysisRunId(value: unknown): string | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const payload = isRecord(value.payload) ? value.payload : value;
  const id = payload.analysis_run_id;
  if (typeof id !== "string" || !UUID_PATTERN.test(id.trim())) {
    return undefined;
  }
  return id.trim().toLowerCase();
}

export function parseAnalysisRequested(value: unknown): AnalysisRequestedEvent {
  if (typeof value === "string") {
    try {
      return parseAnalysisRequested(JSON.parse(value) as unknown);
    } catch (error) {
      if (error instanceof WorkerError) {
        throw error;
      }
      throw new WorkerError("Queue message is not valid JSON", "invalid_message");
    }
  }
  if (!isRecord(value)) {
    throw new WorkerError("Queue message must be an object", "invalid_message");
  }

  const type = asString(value.type, "type");
  if (type !== ANALYSIS_REQUESTED_TYPE) {
    throw new WorkerError(`Unsupported event type ${type}`, "invalid_message");
  }
  if (value.version !== ANALYSIS_REQUESTED_VERSION) {
    throw new WorkerError("version must be 1", "invalid_message");
  }

  const payload = parsePayload(value.payload);
  const orgId = asUuid(value.org_id, "org_id");
  const projectId = asUuid(value.project_id, "project_id");
  if (orgId !== payload.org_id) {
    throw new WorkerError("org_id must match payload.org_id", "invalid_message");
  }
  if (projectId !== payload.project_id) {
    throw new WorkerError("project_id must match payload.project_id", "invalid_message");
  }

  const event: AnalysisRequestedEvent = {
    event_id: asUuid(value.event_id, "event_id"),
    type: ANALYSIS_REQUESTED_TYPE,
    version: ANALYSIS_REQUESTED_VERSION,
    occurred_at: asIsoDate(value.occurred_at, "occurred_at"),
    org_id: orgId,
    project_id: projectId,
    correlation_id: asUuid(value.correlation_id, "correlation_id"),
    payload,
  };
  if (value.actor_user_id !== undefined && value.actor_user_id !== null) {
    event.actor_user_id = asUuid(value.actor_user_id, "actor_user_id");
  }
  return event;
}
