import { createServer, type Server } from "node:http";

export const HEALTH_PATHS = new Set(["/health", "/healthz"]);

function requestPath(url: string | undefined): string {
  return new URL(url ?? "/", "http://127.0.0.1").pathname.replace(/\/+$/, "") || "/";
}

export function createHealthServer(): Server {
  return createServer((req, res) => {
    const path = requestPath(req.url);
    if (req.method === "GET" && HEALTH_PATHS.has(path)) {
      const payload = JSON.stringify({ ok: true, status: "ok" });
      res.writeHead(200, {
        "content-type": "application/json; charset=utf-8",
        "content-length": Buffer.byteLength(payload),
      });
      res.end(payload);
      return;
    }
    const payload = JSON.stringify({ ok: false, error: "Not found" });
    res.writeHead(404, {
      "content-type": "application/json; charset=utf-8",
      "content-length": Buffer.byteLength(payload),
    });
    res.end(payload);
  });
}
