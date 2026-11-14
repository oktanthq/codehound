import { defaultIngestRoot } from "../github/ingest.js";
import { WorkerError } from "./errors.js";

export type EnvMap = Record<string, string | undefined>;

export type WorkerConfig = {
  databaseUrl: string;
  queueName: string;
  ingestRoot: string;
  visibilityTimeoutSeconds: number;
  pollIntervalMs: number;
  maxAttempts: number;
  jobTimeoutMs: number;
  maxFileCount: number;
  maxRepoBytes: number;
  maxFileBytes: number;
  healthPort: number;
};

export const DEFAULT_QUEUE_NAME = "oktant_analysis";
export const DEFAULT_VISIBILITY_TIMEOUT_SECONDS = 600;
export const DEFAULT_POLL_INTERVAL_MS = 2000;
export const DEFAULT_MAX_ATTEMPTS = 3;
export const DEFAULT_JOB_TIMEOUT_MS = 600_000;
export const DEFAULT_MAX_FILE_COUNT = 10_000;
export const DEFAULT_MAX_REPO_BYTES = 100 * 1024 * 1024;
export const DEFAULT_MAX_FILE_BYTES = 512 * 1024;
export const DEFAULT_HEALTH_PORT = 8080;

function readOptional(env: EnvMap, key: string): string | undefined {
  const value = env[key]?.trim();
  if (value === undefined || value.length === 0) {
    return undefined;
  }
  return value;
}

function readInt(env: EnvMap, key: string, fallback: number): number {
  const raw = readOptional(env, key);
  if (raw === undefined) {
    return fallback;
  }
  const value = Number.parseInt(raw, 10);
  if (!Number.isInteger(value) || value < 0) {
    throw new WorkerError(`${key} must be a non-negative integer`, "missing_config");
  }
  return value;
}

export function resolveDatabaseUrl(env: EnvMap = process.env): string | undefined {
  return (
    readOptional(env, "CODEHOUND_DATABASE_URL") ??
    readOptional(env, "SUPABASE_DB_URL") ??
    readOptional(env, "DATABASE_URL")
  );
}

export function loadWorkerConfig(env: EnvMap = process.env): WorkerConfig {
  const databaseUrl = resolveDatabaseUrl(env);
  if (databaseUrl === undefined) {
    throw new WorkerError(
      "Missing required environment variable CODEHOUND_DATABASE_URL (or SUPABASE_DB_URL / DATABASE_URL)",
      "missing_config",
    );
  }

  const healthRaw = readOptional(env, "CODEHOUND_HEALTH_PORT") ?? readOptional(env, "PORT");
  const healthPort = healthRaw === undefined ? DEFAULT_HEALTH_PORT : Number.parseInt(healthRaw, 10);
  if (!Number.isInteger(healthPort) || healthPort < 0 || healthPort > 65535) {
    throw new WorkerError(
      "CODEHOUND_HEALTH_PORT must be an integer between 0 and 65535",
      "missing_config",
    );
  }

  return {
    databaseUrl,
    queueName: readOptional(env, "CODEHOUND_QUEUE_NAME") ?? DEFAULT_QUEUE_NAME,
    ingestRoot: defaultIngestRoot(env),
    visibilityTimeoutSeconds: readInt(
      env,
      "CODEHOUND_VISIBILITY_TIMEOUT_SECONDS",
      DEFAULT_VISIBILITY_TIMEOUT_SECONDS,
    ),
    pollIntervalMs: readInt(env, "CODEHOUND_POLL_INTERVAL_MS", DEFAULT_POLL_INTERVAL_MS),
    maxAttempts: Math.max(1, readInt(env, "CODEHOUND_MAX_ATTEMPTS", DEFAULT_MAX_ATTEMPTS)),
    jobTimeoutMs: readInt(env, "CODEHOUND_JOB_TIMEOUT_MS", DEFAULT_JOB_TIMEOUT_MS),
    maxFileCount: readInt(env, "CODEHOUND_MAX_FILE_COUNT", DEFAULT_MAX_FILE_COUNT),
    maxRepoBytes: readInt(env, "CODEHOUND_MAX_REPO_BYTES", DEFAULT_MAX_REPO_BYTES),
    maxFileBytes: readInt(env, "CODEHOUND_MAX_FILE_BYTES", DEFAULT_MAX_FILE_BYTES),
    healthPort,
  };
}
