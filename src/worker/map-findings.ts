import { randomUUID } from "node:crypto";
import type { Suggestion } from "../suggestions/types.js";
import { VULN_SEVERITIES, type VulnerabilityFinding } from "../security/types.js";
import type { AnalysisRequestedEvent, FindingRow, ProjectSummaryRow } from "./types.js";

export function recommendationForFinding(
  finding: VulnerabilityFinding,
  suggestions: readonly Suggestion[],
): string | null {
  const suggestion = suggestions.find((item) => item.findingId === finding.id);
  if (suggestion !== undefined) {
    const fromChange = suggestion.changes[0]?.description;
    if (suggestion.title.length > 0) {
      return suggestion.title;
    }
    if (fromChange !== undefined && fromChange.length > 0) {
      return fromChange;
    }
  }
  if (finding.category === "dependency" && finding.packageName !== undefined) {
    if (finding.patchedVersion !== undefined) {
      return `Upgrade ${finding.packageName} to ${finding.patchedVersion}`;
    }
    return `Upgrade ${finding.packageName} to a non-vulnerable version`;
  }
  return null;
}

export function mapVulnerabilityToFinding(
  finding: VulnerabilityFinding,
  analysisRunId: string,
  recommendation: string | null,
  id: string = randomUUID(),
): FindingRow {
  return {
    id,
    analysis_run_id: analysisRunId,
    severity: finding.severity,
    title: finding.title,
    description: finding.message,
    file_path: finding.path,
    start_line: finding.startLine ?? null,
    end_line: finding.endLine ?? null,
    recommendation,
    category: finding.category,
    rule_id: finding.ruleId,
    cwe: finding.cwe ?? null,
    evidence: finding.evidence ?? null,
    trace: finding.trace ?? null,
  };
}

export function mapFindings(
  findings: readonly VulnerabilityFinding[],
  analysisRunId: string,
  suggestions: readonly Suggestion[] = [],
): FindingRow[] {
  return findings.map((finding) =>
    mapVulnerabilityToFinding(
      finding,
      analysisRunId,
      recommendationForFinding(finding, suggestions),
    ),
  );
}

export function buildProjectSummary(
  event: AnalysisRequestedEvent,
  findings: readonly VulnerabilityFinding[],
  id: string = randomUUID(),
): ProjectSummaryRow {
  const sha = event.payload.commit_sha.slice(0, 7);
  const repo = event.payload.repo_full_name;
  const counts = new Map<string, number>();
  for (const finding of findings) {
    counts.set(finding.severity, (counts.get(finding.severity) ?? 0) + 1);
  }
  const parts = [...VULN_SEVERITIES]
    .reverse()
    .map((severity) => {
      const count = counts.get(severity) ?? 0;
      return count > 0 ? `${count} ${severity}` : undefined;
    })
    .filter((part): part is string => part !== undefined);
  const summary =
    findings.length === 0
      ? `Security scan of ${repo} at ${sha} found no issues.`
      : `Security scan of ${repo} at ${sha} found ${findings.length} finding(s) (${parts.join(", ")}).`;
  return {
    id,
    analysis_run_id: event.payload.analysis_run_id,
    scope: "repository",
    target_path: "/",
    summary,
  };
}
