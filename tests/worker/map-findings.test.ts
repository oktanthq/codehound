import { describe, expect, it } from "vitest";
import { makeVulnerability } from "../../src/security/types.js";
import {
  buildProjectSummary,
  mapFindings,
  mapVulnerabilityToFinding,
  recommendationForFinding,
} from "../../src/worker/map-findings.js";
import { parseAnalysisRequested } from "../../src/worker/parse.js";
import type { Suggestion } from "../../src/suggestions/types.js";

const event = parseAnalysisRequested({
  event_id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
  type: "analysis.requested",
  version: 1,
  occurred_at: "2026-11-13T19:00:00.000Z",
  org_id: "11111111-1111-4111-8111-111111111111",
  project_id: "22222222-2222-4222-8222-222222222222",
  correlation_id: "44444444-4444-4444-8444-444444444444",
  payload: {
    analysis_run_id: "55555555-5555-4555-8555-555555555555",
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
      token: "ghs_not-a-real-token",
      expires_at: "2026-11-13T20:00:00.000Z",
    },
  },
});

describe("mapVulnerabilityToFinding", () => {
  it("maps VulnerabilityFinding fields onto findings table columns", () => {
    const finding = makeVulnerability({
      ruleId: "sast.eval",
      category: "sast",
      severity: "high",
      title: "Dangerous eval",
      message: "eval() executes attacker-controlled code",
      path: "src/render.ts",
      startLine: 12,
      endLine: 14,
      evidence: "eval(input)",
      cwe: "CWE-95",
      trace: ["src/http.ts:3", "src/render.ts:12"],
    });
    const row = mapVulnerabilityToFinding(
      finding,
      event.payload.analysis_run_id,
      "Remediate sast.eval",
      "77777777-7777-4777-8777-777777777777",
    );
    expect(row).toEqual({
      id: "77777777-7777-4777-8777-777777777777",
      analysis_run_id: event.payload.analysis_run_id,
      severity: "high",
      title: "Dangerous eval",
      description: "eval() executes attacker-controlled code",
      file_path: "src/render.ts",
      start_line: 12,
      end_line: 14,
      recommendation: "Remediate sast.eval",
      category: "sast",
      rule_id: "sast.eval",
      cwe: "CWE-95",
      evidence: "eval(input)",
      trace: ["src/http.ts:3", "src/render.ts:12"],
    });
  });

  it("nulls optional columns when the finding omits them", () => {
    const finding = makeVulnerability({
      ruleId: "secret.hardcoded",
      category: "secret",
      severity: "critical",
      title: "Hardcoded secret",
      message: "Sensitive literal",
      path: "src/config.ts",
    });
    const row = mapVulnerabilityToFinding(finding, event.payload.analysis_run_id, null);
    expect(row.start_line).toBeNull();
    expect(row.end_line).toBeNull();
    expect(row.recommendation).toBeNull();
    expect(row.cwe).toBeNull();
    expect(row.evidence).toBeNull();
    expect(row.trace).toBeNull();
  });
});

describe("recommendationForFinding", () => {
  it("prefers suggestion titles and falls back to dependency upgrades", () => {
    const sast = makeVulnerability({
      ruleId: "sast.eval",
      category: "sast",
      severity: "high",
      title: "Dangerous eval",
      message: "eval",
      path: "src/a.ts",
    });
    const dep = makeVulnerability({
      ruleId: "dep.advisory",
      category: "dependency",
      severity: "high",
      title: "Vulnerable package",
      message: "lodash",
      path: "package.json",
      packageName: "lodash",
      patchedVersion: "4.17.21",
    });
    const suggestions: Suggestion[] = [
      {
        id: "remediate:1",
        title: "Remediate sast.eval",
        kind: "single-file",
        findingId: sast.id,
        changes: [{ path: "src/a.ts", oldText: "a", newText: "b", description: "rewrite" }],
        patch: "",
        impactPaths: ["src/a.ts"],
        validation: { ok: true, problems: [] },
      },
    ];
    expect(recommendationForFinding(sast, suggestions)).toBe("Remediate sast.eval");
    expect(recommendationForFinding(dep, [])).toBe("Upgrade lodash to 4.17.21");
  });
});

describe("mapFindings and buildProjectSummary", () => {
  it("maps a batch and summarizes counts by severity", () => {
    const findings = [
      makeVulnerability({
        ruleId: "sast.eval",
        category: "sast",
        severity: "high",
        title: "eval",
        message: "eval",
        path: "a.ts",
      }),
      makeVulnerability({
        ruleId: "secret.hardcoded",
        category: "secret",
        severity: "critical",
        title: "secret",
        message: "secret",
        path: "b.ts",
      }),
    ];
    const rows = mapFindings(findings, event.payload.analysis_run_id);
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.rule_id)).toEqual(["sast.eval", "secret.hardcoded"]);
    const summary = buildProjectSummary(event, findings, "88888888-8888-4888-8888-888888888888");
    expect(summary.scope).toBe("repository");
    expect(summary.target_path).toBe("/");
    expect(summary.summary).toBe(
      "Security scan of acme/web at abc123d found 2 finding(s) (1 critical, 1 high).",
    );
  });

  it("summarizes a clean scan", () => {
    expect(buildProjectSummary(event, []).summary).toBe(
      "Security scan of acme/web at abc123d found no issues.",
    );
  });
});
