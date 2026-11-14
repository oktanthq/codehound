import type { Sql } from "postgres";
import type { FindingRow, ProjectSummaryRow } from "./types.js";

export type AnalysisStore = {
  markRunning: (runId: string, startedAt: Date) => Promise<void>;
  replaceFindings: (runId: string, findings: readonly FindingRow[]) => Promise<void>;
  replaceSummaries: (runId: string, summaries: readonly ProjectSummaryRow[]) => Promise<void>;
  markCompleted: (runId: string, completedAt: Date) => Promise<void>;
  markFailed: (
    runId: string,
    completedAt: Date,
    errorCode: string,
    errorMessage: string,
  ) => Promise<void>;
};

const FINDING_COLUMNS = [
  "id",
  "analysis_run_id",
  "severity",
  "title",
  "description",
  "file_path",
  "start_line",
  "end_line",
  "recommendation",
  "category",
  "rule_id",
  "cwe",
  "evidence",
  "trace",
] as const;

const SUMMARY_COLUMNS = ["id", "analysis_run_id", "scope", "target_path", "summary"] as const;

export class PostgresAnalysisStore implements AnalysisStore {
  constructor(private readonly sql: Sql) {}

  async markRunning(runId: string, startedAt: Date): Promise<void> {
    await this.sql`
      UPDATE analysis_runs
      SET
        status = 'running',
        started_at = COALESCE(started_at, ${startedAt.toISOString()}::timestamptz),
        error_code = NULL,
        error_message = NULL
      WHERE id = ${runId}::uuid
        AND status IS DISTINCT FROM 'cancelled'
    `;
  }

  async replaceFindings(runId: string, findings: readonly FindingRow[]): Promise<void> {
    await this.sql.begin(async (tx) => {
      await tx`DELETE FROM findings WHERE analysis_run_id = ${runId}::uuid`;
      if (findings.length === 0) {
        return;
      }
      const rows = findings.map((finding) => ({
        ...finding,
        trace: finding.trace,
      }));
      await tx`INSERT INTO findings ${tx(rows, FINDING_COLUMNS)}`;
    });
  }

  async replaceSummaries(runId: string, summaries: readonly ProjectSummaryRow[]): Promise<void> {
    await this.sql.begin(async (tx) => {
      await tx`DELETE FROM project_summaries WHERE analysis_run_id = ${runId}::uuid`;
      if (summaries.length === 0) {
        return;
      }
      await tx`INSERT INTO project_summaries ${tx(summaries, SUMMARY_COLUMNS)}`;
    });
  }

  async markCompleted(runId: string, completedAt: Date): Promise<void> {
    await this.sql`
      UPDATE analysis_runs
      SET
        status = 'completed',
        completed_at = ${completedAt.toISOString()}::timestamptz,
        error_code = NULL,
        error_message = NULL
      WHERE id = ${runId}::uuid
        AND status IS DISTINCT FROM 'cancelled'
    `;
  }

  async markFailed(
    runId: string,
    completedAt: Date,
    errorCode: string,
    errorMessage: string,
  ): Promise<void> {
    await this.sql`
      UPDATE analysis_runs
      SET
        status = 'failed',
        completed_at = ${completedAt.toISOString()}::timestamptz,
        error_code = ${errorCode},
        error_message = ${errorMessage}
      WHERE id = ${runId}::uuid
        AND status IS DISTINCT FROM 'cancelled'
    `;
  }
}
