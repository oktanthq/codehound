import { describe, expect, it } from "vitest";
import { jobSecrets, redactWorkerText } from "../../src/worker/redact.js";

describe("redactWorkerText", () => {
  it("strips installation tokens and authenticated clone URLs", () => {
    const token = "ghs_abcdefghijklmnopqrstuvwxyz";
    const url = `https://x-access-token:${token}@github.com/acme/web.git`;
    const secrets = jobSecrets(token, url);
    const text = redactWorkerText(`clone failed for ${url} token=${token}`, secrets);
    expect(text).not.toContain(token);
    expect(text).toContain("[redacted]");
  });

  it("redacts token-shaped strings even when they were not listed as secrets", () => {
    const text = redactWorkerText("fatal: ghs_unlistedtokenvalue leaked");
    expect(text).not.toContain("ghs_unlistedtokenvalue");
    expect(text).toContain("[redacted]");
  });
});
