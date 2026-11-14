import { describe, expect, it } from "vitest";
import { WorkerError } from "../../src/worker/errors.js";
import { parseAnalysisRequested, peekAnalysisRunId } from "../../src/worker/parse.js";

const RUN_ID = "55555555-5555-4555-8555-555555555555";

function validMessage(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    event_id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    type: "analysis.requested",
    version: 1,
    occurred_at: "2026-11-13T19:00:00.000Z",
    org_id: "11111111-1111-4111-8111-111111111111",
    project_id: "22222222-2222-4222-8222-222222222222",
    actor_user_id: "33333333-3333-4333-8333-333333333333",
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
        token: "ghs_not-a-real-token",
        expires_at: "2026-11-13T20:00:00.000Z",
      },
    },
    ...overrides,
  };
}

describe("parseAnalysisRequested", () => {
  it("parses the section 4.1 analysis.requested envelope", () => {
    const event = parseAnalysisRequested(validMessage());
    expect(event.type).toBe("analysis.requested");
    expect(event.version).toBe(1);
    expect(event.payload.analysis_type).toBe("security");
    expect(event.payload.trigger).toBe("manual");
    expect(event.payload.requested_analyzers).toEqual(["sast", "secrets", "dependencies"]);
    expect(event.payload.access.kind).toBe("installation_token");
    expect(event.payload.installation_id).toBe(123456);
    expect(event.actor_user_id).toBe("33333333-3333-4333-8333-333333333333");
  });

  it("parses a JSON string and omits actor_user_id when absent", () => {
    const raw = validMessage();
    delete raw.actor_user_id;
    const event = parseAnalysisRequested(JSON.stringify(raw));
    expect(event.event_id).toBe("aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee");
    expect(event.actor_user_id).toBeUndefined();
  });

  it("rejects unknown event types and analysis_type values", () => {
    expect(() => parseAnalysisRequested(validMessage({ type: "analysis.completed" }))).toThrow(
      WorkerError,
    );
    expect(() =>
      parseAnalysisRequested(
        validMessage({
          payload: {
            ...(validMessage().payload as Record<string, unknown>),
            analysis_type: "code_scan",
          },
        }),
      ),
    ).toThrow(/analysis_type/);
  });

  it("rejects mismatched org_id and expired-looking access without a token", () => {
    expect(() =>
      parseAnalysisRequested(
        validMessage({
          org_id: "99999999-9999-4999-8999-999999999999",
        }),
      ),
    ).toThrow(/org_id must match/);
    expect(() =>
      parseAnalysisRequested(
        validMessage({
          payload: {
            ...(validMessage().payload as Record<string, unknown>),
            access: { kind: "installation_token", expires_at: "2026-11-13T20:00:00.000Z" },
          },
        }),
      ),
    ).toThrow(/payload.access.token/);
  });

  it("does not include the installation token in parse error messages", () => {
    try {
      parseAnalysisRequested(
        validMessage({
          payload: {
            ...(validMessage().payload as Record<string, unknown>),
            commit_sha: "not-a-sha",
          },
        }),
      );
      throw new Error("expected parse to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(WorkerError);
      expect((error as WorkerError).message).not.toContain("ghs_not-a-real-token");
    }
  });
});

describe("peekAnalysisRunId", () => {
  it("reads analysis_run_id from a partial payload", () => {
    expect(peekAnalysisRunId(validMessage())).toBe(RUN_ID);
    expect(peekAnalysisRunId({ payload: { analysis_run_id: RUN_ID } })).toBe(RUN_ID);
    expect(peekAnalysisRunId({ analysis_run_id: "nope" })).toBeUndefined();
  });
});
