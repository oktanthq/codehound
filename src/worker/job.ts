import { GitHubAppError } from "../github/errors.js";
import { systemClock, type Clock } from "../github/clock.js";
import type { FetchingGitCli } from "../github/git.js";
import { WorkerError, isWorkerError } from "./errors.js";
import { cloneJobWorktree, removeWorktree, worktreePath } from "./clone.js";
import type { WorkerConfig } from "./config.js";
import { parseAnalysisRequested, peekAnalysisRunId } from "./parse.js";
import type { AnalysisQueue, QueueMessage } from "./queue.js";
import { jobSecrets, redactWorkerText } from "./redact.js";
import { runSecurityScan, type ScanJobResult } from "./scan.js";
import type { AnalysisStore } from "./store.js";
import type { AnalysisRequestedEvent } from "./types.js";

export type WorkerLogger = {
  info: (message: string, extra?: Record<string, unknown>) => void;
  error: (message: string, extra?: Record<string, unknown>) => void;
};

export const consoleWorkerLogger: WorkerLogger = {
  info(message, extra) {
    if (extra === undefined) {
      console.log(message);
      return;
    }
    console.log(message, extra);
  },
  error(message, extra) {
    if (extra === undefined) {
      console.error(message);
      return;
    }
    console.error(message, extra);
  },
};

export type HandleMessageResult = "completed" | "failed" | "retry";

export type ProcessJob = (
  event: AnalysisRequestedEvent,
  worktree: string,
) => Promise<ScanJobResult>;

export type HandleMessageOptions = {
  queue: AnalysisQueue;
  store: AnalysisStore;
  config: WorkerConfig;
  clock?: Clock;
  logger?: WorkerLogger;
  git?: FetchingGitCli;
  processJob?: ProcessJob;
  resolveWorktree?: (event: AnalysisRequestedEvent) => string;
  cleanupWorktree?: (path: string) => Promise<void>;
};

function defaultProcessJob(git: FetchingGitCli | undefined, config: WorkerConfig): ProcessJob {
  return async (event, worktree) => {
    await cloneJobWorktree(event, worktree, git);
    return runSecurityScan(event, worktree, {
      maxFileCount: config.maxFileCount,
      maxRepoBytes: config.maxRepoBytes,
      maxFileBytes: config.maxFileBytes,
    });
  };
}

function retryBackoffSeconds(readCt: number, visibilityTimeoutSeconds: number): number {
  const delay = Math.min(30 * 2 ** Math.max(readCt - 1, 0), visibilityTimeoutSeconds);
  return Math.max(1, delay);
}

function isRetryable(error: unknown): boolean {
  if (isWorkerError(error)) {
    return error.retryable;
  }
  if (error instanceof GitHubAppError) {
    return (
      error.code === "CLONE_FAILED" ||
      error.code === "GIT_FAILED" ||
      error.code === "INGEST_FAILED" ||
      error.status === 429 ||
      (error.status !== undefined && error.status >= 500)
    );
  }
  return true;
}

function errorCode(error: unknown): string {
  if (isWorkerError(error)) {
    return error.code;
  }
  if (error instanceof GitHubAppError) {
    return error.code.toLowerCase();
  }
  return "scan_failed";
}

function errorMessage(error: unknown, secrets: readonly string[]): string {
  const raw = error instanceof Error ? error.message : "scan failed";
  return redactWorkerText(raw, secrets);
}

export async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  if (ms <= 0) {
    return promise;
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new WorkerError("Scan timed out", "timeout", true));
        }, ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

function collectSecrets(event: AnalysisRequestedEvent | undefined, raw: unknown): string[] {
  const secrets: string[] = [];
  if (event !== undefined) {
    secrets.push(...jobSecrets(event.payload.access.token, event.payload.clone_url));
  } else if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) {
    const record = raw as Record<string, unknown>;
    const payload =
      record.payload !== null && typeof record.payload === "object"
        ? (record.payload as Record<string, unknown>)
        : record;
    const access =
      payload.access !== null && typeof payload.access === "object"
        ? (payload.access as Record<string, unknown>)
        : undefined;
    if (typeof access?.token === "string") {
      secrets.push(
        ...jobSecrets(
          access.token,
          typeof payload.clone_url === "string" ? payload.clone_url : undefined,
        ),
      );
    }
  }
  return secrets;
}

function assertTokenFresh(event: AnalysisRequestedEvent, now: Date): void {
  const expiresAt = Date.parse(event.payload.access.expires_at);
  if (Number.isNaN(expiresAt) || expiresAt <= now.getTime() + 15_000) {
    throw new WorkerError("Installation token has expired", "token_expired");
  }
}

export async function handleQueueMessage(
  message: QueueMessage,
  options: HandleMessageOptions,
): Promise<HandleMessageResult> {
  const clock = options.clock ?? systemClock;
  const logger = options.logger ?? consoleWorkerLogger;
  const processJob = options.processJob ?? defaultProcessJob(options.git, options.config);
  const resolveWorktree =
    options.resolveWorktree ?? ((event) => worktreePath(options.config.ingestRoot, event));
  const cleanupWorktree = options.cleanupWorktree ?? removeWorktree;
  const now = clock.now();

  const secrets = collectSecrets(undefined, message.message);
  let parsed: AnalysisRequestedEvent;
  try {
    parsed = parseAnalysisRequested(message.message);
    secrets.push(...collectSecrets(parsed, message.message));
  } catch (error) {
    const runId = peekAnalysisRunId(message.message);
    const code = errorCode(error);
    const text = errorMessage(error, secrets);
    logger.error("Dropped invalid analysis job", { code, error: text });
    if (runId !== undefined) {
      await options.store.markFailed(runId, now, code, text);
    }
    await options.queue.delete(message.msgId);
    return "failed";
  }

  const runId = parsed.payload.analysis_run_id;
  if (message.readCt > options.config.maxAttempts) {
    await options.store.markFailed(
      runId,
      now,
      "max_attempts",
      `Gave up after ${options.config.maxAttempts} attempts`,
    );
    await options.queue.delete(message.msgId);
    return "failed";
  }

  const destination = resolveWorktree(parsed);
  try {
    assertTokenFresh(parsed, now);
    await withTimeout(
      (async () => {
        await options.store.markRunning(runId, clock.now());
        const result = await processJob(parsed, destination);
        await options.store.replaceFindings(runId, result.findings);
        await options.store.replaceSummaries(runId, result.summaries);
        await options.store.markCompleted(runId, clock.now());
      })(),
      options.config.jobTimeoutMs,
    );
    await options.queue.delete(message.msgId);
    logger.info("Completed analysis run", {
      analysis_run_id: runId,
      repo: parsed.payload.repo_full_name,
      commit_sha: parsed.payload.commit_sha,
      event_id: parsed.event_id,
    });
    return "completed";
  } catch (error) {
    const code = errorCode(error);
    const text = errorMessage(error, secrets);
    const retryable = isRetryable(error) && message.readCt < options.config.maxAttempts;
    if (retryable) {
      await options.queue.setVt(
        message.msgId,
        retryBackoffSeconds(message.readCt, options.config.visibilityTimeoutSeconds),
      );
      logger.error("Retrying analysis run", {
        analysis_run_id: runId,
        code,
        error: text,
        read_ct: message.readCt,
      });
      return "retry";
    }
    await options.store.markFailed(runId, clock.now(), code, text);
    await options.queue.delete(message.msgId);
    logger.error("Failed analysis run", {
      analysis_run_id: runId,
      code,
      error: text,
      read_ct: message.readCt,
    });
    return "failed";
  } finally {
    try {
      await cleanupWorktree(destination);
    } catch (error) {
      logger.error("Failed to delete worktree", { error: errorMessage(error, secrets) });
    }
  }
}
