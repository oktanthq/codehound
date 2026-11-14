import type { WorkerConfig } from "./config.js";
import { handleQueueMessage, type HandleMessageOptions, type WorkerLogger } from "./job.js";
import type { AnalysisQueue } from "./queue.js";

export type SleepFn = (ms: number) => Promise<void>;

export const systemSleep: SleepFn = (ms) =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export type WorkerLoopOptions = HandleMessageOptions & {
  queue: AnalysisQueue;
  config: WorkerConfig;
  signal?: AbortSignal;
  sleep?: SleepFn;
  logger?: WorkerLogger;
};

export async function runWorkerLoop(options: WorkerLoopOptions): Promise<void> {
  const sleep = options.sleep ?? systemSleep;
  const logger = options.logger;
  while (options.signal === undefined || !options.signal.aborted) {
    let messages;
    try {
      messages = await options.queue.read(options.config.visibilityTimeoutSeconds, 1);
    } catch (error) {
      const message = error instanceof Error ? error.message : "queue read failed";
      logger?.error("Failed to read analysis queue", { error: message });
      await sleep(options.config.pollIntervalMs);
      continue;
    }
    if (messages.length === 0) {
      await sleep(options.config.pollIntervalMs);
      continue;
    }
    for (const message of messages) {
      if (options.signal?.aborted) {
        return;
      }
      await handleQueueMessage(message, options);
    }
  }
}
