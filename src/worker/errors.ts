export const WORKER_ERROR_CODES = [
  "invalid_message",
  "missing_config",
  "token_expired",
  "repo_too_large",
  "clone_failed",
  "timeout",
  "scan_failed",
  "persist_failed",
  "max_attempts",
] as const;

export type WorkerErrorCode = (typeof WORKER_ERROR_CODES)[number];

export class WorkerError extends Error {
  readonly code: WorkerErrorCode;
  readonly retryable: boolean;

  constructor(message: string, code: WorkerErrorCode, retryable = false) {
    super(message);
    this.name = "WorkerError";
    this.code = code;
    this.retryable = retryable;
  }
}

export function isWorkerError(error: unknown): error is WorkerError {
  return error instanceof WorkerError;
}
