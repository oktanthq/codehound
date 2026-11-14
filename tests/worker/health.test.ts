import { describe, expect, it } from "vitest";
import { createHealthServer } from "../../src/worker/health.js";
import { listenLocal } from "../helpers/listen.js";

describe("worker health endpoint", () => {
  it("returns ok on /health and /healthz", async () => {
    const started = await listenLocal(createHealthServer());
    try {
      const health = await fetch(`${started.url}/health`);
      expect(health.status).toBe(200);
      expect(await health.json()).toEqual({ ok: true, status: "ok" });
      const healthz = await fetch(`${started.url}/healthz`);
      expect(healthz.status).toBe(200);
      const missing = await fetch(`${started.url}/ready`);
      expect(missing.status).toBe(404);
    } finally {
      await started.close();
    }
  });
});
