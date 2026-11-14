import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { commitShaMatches, ProcessGitCli } from "../../src/github/git.js";
import { cloneWithToken } from "../../src/worker/clone.js";
import { createOriginRepository } from "../helpers/git-origin.js";

describe("commitShaMatches", () => {
  it("accepts full and abbreviated SHAs", () => {
    const full = "abc123def4567890abc123def4567890abc123de";
    expect(commitShaMatches(full, full)).toBe(true);
    expect(commitShaMatches(full, full.slice(0, 7))).toBe(true);
    expect(commitShaMatches(full, "9999999")).toBe(false);
  });
});

describe("cloneWithToken", () => {
  it("checks out the requested SHA from a local origin", async () => {
    const origin = await createOriginRepository();
    const dest = await mkdtemp(join(tmpdir(), "codehound-clone-"));
    try {
      await cloneWithToken({
        cloneUrl: origin.path,
        token: "ghs_unused-for-local-path",
        sha: origin.sha,
        destination: dest,
        git: new ProcessGitCli(),
      });
      const head = await new ProcessGitCli().revParse(dest, "HEAD");
      expect(commitShaMatches(head, origin.sha)).toBe(true);
    } finally {
      await rm(dest, { recursive: true, force: true });
      await rm(origin.path, { recursive: true, force: true });
    }
  });
});
