import type { Server } from "node:http";
import { closeServer, listenServer } from "../server/webhooks.js";
import { loadWorkerConfig } from "./config.js";
import { createWorkerSql } from "./db.js";
import { WorkerError } from "./errors.js";
import { createHealthServer } from "./health.js";
import { consoleWorkerLogger } from "./job.js";
import { runWorkerLoop } from "./loop.js";
import { PostgresPgmqQueue } from "./queue.js";
import { PostgresAnalysisStore } from "./store.js";

export async function startWorkerFromEnv(
  env: Record<string, string | undefined> = process.env,
): Promise<void> {
  const config = loadWorkerConfig(env);
  const sql = createWorkerSql(config.databaseUrl);
  const queue = new PostgresPgmqQueue(sql, config.queueName);
  const store = new PostgresAnalysisStore(sql);
  const abort = new AbortController();
  let health: Server | undefined;

  const shutdown = () => {
    abort.abort();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  if (config.healthPort > 0) {
    health = createHealthServer();
    const port = await listenServer(health, config.healthPort, "0.0.0.0");
    consoleWorkerLogger.info(`Codehound worker health listening on http://0.0.0.0:${port}/health`);
  }

  consoleWorkerLogger.info("Codehound worker consuming analysis.requested", {
    queue: config.queueName,
  });

  try {
    await runWorkerLoop({
      queue,
      store,
      config,
      signal: abort.signal,
      logger: consoleWorkerLogger,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "worker failed";
    throw error instanceof WorkerError ? error : new WorkerError(message, "scan_failed", true);
  } finally {
    process.off("SIGINT", shutdown);
    process.off("SIGTERM", shutdown);
    if (health !== undefined) {
      await closeServer(health).catch(() => undefined);
    }
    await sql.end({ timeout: 5 });
  }
}
