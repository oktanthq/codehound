import { describe, expect, it } from "vitest";
import { WorkerError } from "../../src/worker/errors.js";
import { handleQueueMessage } from "../../src/worker/job.js";
import type { AnalysisQueue, QueueMessage } from "../../src/worker/queue.js";
import type { AnalysisStore } from "../../src/worker/store.js";
import type { WorkerConfig } from "../../src/worker/config.js";
import type { FindingRow, ProjectSummaryRow } from "../../src/worker/types.js";
import { parseAnalysisRequested } from "../../src/worker/parse.js";

const RUN_ID = "55555555-5555-4555-8555-555555555555";
const TOKEN = "ghs_live-install-token-do-not-log";

function validMessage(): Record<string, unknown> {
  return {
    event_id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    type: "analysis.requested",
    version: 1,
    occurred_at: "2026-11-13T19:00:00.000Z",
    org_id: "11111111-1111-4111-8111-111111111111",
    project_id: "22222222-2222-4222-8222-222222222222",
    correlation_id: "44444444-4444-4444-8444-444444444444",
    payload: {
      analysis_run_id: RUN_ID,
      org_id: "11111111-1111-4111-8111-111111111111",
      project_id: "22222222-2222-4222-8222-222222222222",
      repository_id: "66666666-6666-4666-8666-666666666666",
      provider: "github",
      repo_full_name: "acme/web",
      clone_url: "https://github.com/acme/web.git",
      default_branch: "main",
      commit_sha: "abc123def4567890abc123def4567890abc123de",
      ref: "refs/heads/main",
      trigger: "manual",
      analysis_type: "security",
      requested_analyzers: ["sast", "secrets", "dependencies"],
      installation_id: 123456,
      access: {
        kind: "installation_token",
        token: TOKEN,
        expires_at: "2026-11-13T20:00:00.000Z",
      },
    },
  };
}

const config: WorkerConfig = {
  databaseUrl: "postgres://codehound:secret@127.0.0.1:5432/postgres",
  queueName: "oktant_analysis",
  ingestRoot: "/tmp/codehound-test-ingest",
  visibilityTimeoutSeconds: 600,
  pollIntervalMs: 10,
  maxAttempts: 3,
  jobTimeoutMs: 5_000,
  maxFileCount: 100,
  maxRepoBytes: 1_000_000,
  maxFileBytes: 10_000,
  healthPort: 0,
};

class FakeQueue implements AnalysisQueue {
  deleted: number[] = [];
  setVtCalls: { msgId: number; seconds: number }[] = [];

  async read(): Promise<QueueMessage[]> {
    return [];
  }

  async delete(msgId: number): Promise<boolean> {
    this.deleted.push(msgId);
    return true;
  }

  async setVt(msgId: number, visibilityTimeoutSeconds: number): Promise<void> {
    this.setVtCalls.push({ msgId, seconds: visibilityTimeoutSeconds });
  }
}

class FakeStore implements AnalysisStore {
  running: string[] = [];
  completed: string[] = [];
  failed: { runId: string; code: string; message: string }[] = [];
  findings: FindingRow[] = [];
  summaries: ProjectSummaryRow[] = [];

  async markRunning(runId: string): Promise<void> {
    this.running.push(runId);
  }

  async replaceFindings(_runId: string, findings: readonly FindingRow[]): Promise<void> {
    this.findings = [...findings];
  }

  async replaceSummaries(_runId: string, summaries: readonly ProjectSummaryRow[]): Promise<void> {
    this.summaries = [...summaries];
  }

  async markCompleted(runId: string): Promise<void> {
    this.completed.push(runId);
  }

  async markFailed(
    runId: string,
    _completedAt: Date,
    errorCode: string,
    errorMessage: string,
  ): Promise<void> {
    this.failed.push({ runId, code: errorCode, message: errorMessage });
  }
}

function queueMessage(overrides: Partial<QueueMessage> & { message?: unknown } = {}): QueueMessage {
  return {
    msgId: 11,
    readCt: 1,
    enqueuedAt: new Date("2026-11-13T19:00:00.000Z"),
    vt: new Date("2026-11-13T19:10:00.000Z"),
    message: validMessage(),
    ...overrides,
  };
}

const clock = {
  nowSeconds: () => Date.parse("2026-11-13T19:05:00.000Z") / 1000,
  now: () => new Date("2026-11-13T19:05:00.000Z"),
};

const silentLogger = {
  info: () => undefined,
  error: () => undefined,
};

describe("handleQueueMessage", () => {
  it("writes findings, marks completed, and deletes the message on success", async () => {
    const queue = new FakeQueue();
    const store = new FakeStore();
    const cleaned: string[] = [];
    const finding: FindingRow = {
      id: "77777777-7777-4777-8777-777777777777",
      analysis_run_id: RUN_ID,
      severity: "high",
      title: "Dangerous eval",
      description: "eval()",
      file_path: "src/a.ts",
      start_line: 1,
      end_line: 1,
      recommendation: "Remediate sast.eval",
      category: "sast",
      rule_id: "sast.eval",
      cwe: "CWE-95",
      evidence: "eval(x)",
      trace: null,
    };
    const result = await handleQueueMessage(queueMessage(), {
      queue,
      store,
      config,
      clock,
      logger: silentLogger,
      processJob: async () => ({
        findings: [finding],
        summaries: [
          {
            id: "88888888-8888-4888-8888-888888888888",
            analysis_run_id: RUN_ID,
            scope: "repository",
            target_path: "/",
            summary: "1 finding",
          },
        ],
        vulnerabilityCount: 1,
      }),
      cleanupWorktree: async (path) => {
        cleaned.push(path);
      },
    });
    expect(result).toBe("completed");
    expect(store.running).toEqual([RUN_ID]);
    expect(store.completed).toEqual([RUN_ID]);
    expect(store.findings).toEqual([finding]);
    expect(store.summaries).toHaveLength(1);
    expect(queue.deleted).toEqual([11]);
    expect(cleaned).toHaveLength(1);
    expect(cleaned[0]).toContain(RUN_ID);
  });

  it("leaves the message for retry on a retryable error before max attempts", async () => {
    const queue = new FakeQueue();
    const store = new FakeStore();
    const cleaned: string[] = [];
    const result = await handleQueueMessage(queueMessage({ readCt: 1 }), {
      queue,
      store,
      config,
      clock,
      logger: silentLogger,
      processJob: async () => {
        throw new WorkerError(`clone failed: ${TOKEN}`, "clone_failed", true);
      },
      cleanupWorktree: async (path) => {
        cleaned.push(path);
      },
    });
    expect(result).toBe("retry");
    expect(store.failed).toEqual([]);
    expect(store.completed).toEqual([]);
    expect(queue.deleted).toEqual([]);
    expect(queue.setVtCalls).toEqual([{ msgId: 11, seconds: 30 }]);
    expect(cleaned).toHaveLength(1);
  });

  it("marks failed and deletes after the last retryable attempt", async () => {
    const queue = new FakeQueue();
    const store = new FakeStore();
    const result = await handleQueueMessage(queueMessage({ readCt: 3 }), {
      queue,
      store,
      config,
      clock,
      logger: silentLogger,
      processJob: async () => {
        throw new WorkerError(`clone failed: ${TOKEN}`, "clone_failed", true);
      },
      cleanupWorktree: async () => undefined,
    });
    expect(result).toBe("failed");
    expect(store.failed).toHaveLength(1);
    expect(store.failed[0]?.runId).toBe(RUN_ID);
    expect(store.failed[0]?.code).toBe("clone_failed");
    expect(store.failed[0]?.message).not.toContain(TOKEN);
    expect(store.failed[0]?.message).toContain("[redacted]");
    expect(queue.deleted).toEqual([11]);
    expect(queue.setVtCalls).toEqual([]);
  });

  it("marks failed without retrying when read_ct already exceeds max attempts", async () => {
    const queue = new FakeQueue();
    const store = new FakeStore();
    const processed: string[] = [];
    const result = await handleQueueMessage(queueMessage({ readCt: 4 }), {
      queue,
      store,
      config,
      clock,
      logger: silentLogger,
      processJob: async (event) => {
        processed.push(event.payload.analysis_run_id);
        throw new Error("should not run");
      },
      cleanupWorktree: async () => undefined,
    });
    expect(result).toBe("failed");
    expect(processed).toEqual([]);
    expect(store.failed[0]?.code).toBe("max_attempts");
    expect(queue.deleted).toEqual([11]);
  });

  it("marks the run failed and deletes poison-pill messages", async () => {
    const queue = new FakeQueue();
    const store = new FakeStore();
    const raw = validMessage();
    (raw.payload as Record<string, unknown>).commit_sha = "not-a-sha";
    const result = await handleQueueMessage(queueMessage({ message: raw }), {
      queue,
      store,
      config,
      clock,
      logger: silentLogger,
      processJob: async () => {
        throw new Error("should not run");
      },
    });
    expect(result).toBe("failed");
    expect(store.failed[0]?.code).toBe("invalid_message");
    expect(store.failed[0]?.message).not.toContain(TOKEN);
    expect(queue.deleted).toEqual([11]);
  });

  it("fails clearly when the installation token is expired", async () => {
    const queue = new FakeQueue();
    const store = new FakeStore();
    const expiredClock = {
      nowSeconds: () => Date.parse("2026-11-13T21:00:00.000Z") / 1000,
      now: () => new Date("2026-11-13T21:00:00.000Z"),
    };
    const result = await handleQueueMessage(queueMessage(), {
      queue,
      store,
      config,
      clock: expiredClock,
      logger: silentLogger,
      processJob: async () => {
        throw new Error("should not run");
      },
      cleanupWorktree: async () => undefined,
    });
    expect(result).toBe("failed");
    expect(store.failed[0]?.code).toBe("token_expired");
    expect(queue.deleted).toEqual([11]);
  });

  it("deletes the worktree when a non-retryable scan error occurs", async () => {
    const queue = new FakeQueue();
    const store = new FakeStore();
    const cleaned: string[] = [];
    const result = await handleQueueMessage(queueMessage(), {
      queue,
      store,
      config,
      clock,
      logger: silentLogger,
      processJob: async () => {
        throw new WorkerError(
          "Repository exceeds scan limits (20000 files, 1 bytes; max 10000 files / 1 bytes)",
          "repo_too_large",
        );
      },
      cleanupWorktree: async (path) => {
        cleaned.push(path);
      },
    });
    expect(result).toBe("failed");
    expect(store.failed[0]?.code).toBe("repo_too_large");
    expect(queue.deleted).toEqual([11]);
    expect(cleaned).toHaveLength(1);
  });
});

describe("parse fixture", () => {
  it("stays aligned with the queue contract used by retry tests", () => {
    expect(parseAnalysisRequested(validMessage()).payload.access.token).toBe(TOKEN);
  });
});
