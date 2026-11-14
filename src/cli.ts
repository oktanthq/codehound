#!/usr/bin/env node
import { startWebhookServerFromEnv } from "./server/webhooks.js";
import { startWorkerFromEnv } from "./worker/start.js";
import { redactWorkerText } from "./worker/redact.js";

async function main(): Promise<void> {
  const command = process.argv[2];
  if (command === "serve") {
    const started = await startWebhookServerFromEnv();
    const shutdown = () => {
      void started.close().then(() => {
        process.exit(0);
      });
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
    console.log(
      `Codehound webhook server listening on http://127.0.0.1:${started.port}/webhooks/github`,
    );
    return;
  }

  if (command === "worker") {
    await startWorkerFromEnv();
    return;
  }

  console.error("Usage: codehound <serve|worker>");
  process.exitCode = 1;
}

main().catch((error: unknown) => {
  const raw = error instanceof Error ? error.message : "Failed to start Codehound";
  console.error(redactWorkerText(raw));
  process.exitCode = 1;
});
