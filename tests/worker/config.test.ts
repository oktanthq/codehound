import { describe, expect, it } from "vitest";
import { DEFAULT_QUEUE_NAME, loadWorkerConfig } from "../../src/worker/config.js";
import { WorkerError } from "../../src/worker/errors.js";

describe("loadWorkerConfig", () => {
  it("reads the database URL and queue name", () => {
    const config = loadWorkerConfig({
      CODEHOUND_DATABASE_URL: "postgres://codehound@localhost/postgres",
      CODEHOUND_QUEUE_NAME: "oktant_analysis",
      CODEHOUND_INGEST_ROOT: "/tmp/worktrees",
    });
    expect(config.databaseUrl).toBe("postgres://codehound@localhost/postgres");
    expect(config.queueName).toBe(DEFAULT_QUEUE_NAME);
    expect(config.ingestRoot).toBe("/tmp/worktrees");
    expect(config.maxAttempts).toBe(3);
  });

  it("falls back to SUPABASE_DB_URL and PORT", () => {
    const config = loadWorkerConfig({
      SUPABASE_DB_URL: "postgres://postgres@127.0.0.1/postgres",
      PORT: "9090",
    });
    expect(config.databaseUrl).toBe("postgres://postgres@127.0.0.1/postgres");
    expect(config.healthPort).toBe(9090);
  });

  it("fails when no database URL is set", () => {
    expect(() => loadWorkerConfig({})).toThrow(WorkerError);
  });
});
