import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  analysisFilesFromIngest,
  createDefaultAnalysisPipeline,
  loadAnalysisContents,
} from "../analysis/index.js";
import { fileInventory } from "../github/languages.js";
import { listIngestedFiles } from "../github/walk.js";
import { securityContext } from "../security/architecture.js";
import { createDefaultSecurityPipeline } from "../security/engine.js";
import { suggestRemediations } from "../security/remediate.js";
import type { AnalysisRun } from "../analysis/types.js";
import type { SecurityPipeline } from "../security/engine.js";
import type { VulnerabilityFinding } from "../security/types.js";
import { WorkerError } from "./errors.js";
import { buildProjectSummary, mapFindings } from "./map-findings.js";
import type { AnalysisRequestedEvent, FindingRow, ProjectSummaryRow } from "./types.js";

export type ScanLimits = {
  maxFileCount: number;
  maxRepoBytes: number;
  maxFileBytes: number;
};

export type ScanJobResult = {
  findings: FindingRow[];
  summaries: ProjectSummaryRow[];
  vulnerabilityCount: number;
};

export async function loadScanFiles(
  worktree: string,
  maxFileBytes: number,
): Promise<{ files: Map<string, string>; fileCount: number; byteSize: number }> {
  const ingested = await listIngestedFiles(worktree);
  const inventory = fileInventory(ingested);
  const files = new Map<string, string>();
  for (const file of ingested) {
    if (file.size > maxFileBytes) {
      continue;
    }
    try {
      files.set(file.path, await readFile(join(worktree, file.path), "utf8"));
    } catch {
      // Unreadable files are skipped; scanners operate on the loaded set.
    }
  }
  return { files, fileCount: inventory.fileCount, byteSize: inventory.byteSize };
}

function assertWithinLimits(fileCount: number, byteSize: number, limits: ScanLimits): void {
  if (fileCount > limits.maxFileCount || byteSize > limits.maxRepoBytes) {
    throw new WorkerError(
      `Repository exceeds scan limits (${fileCount} files, ${byteSize} bytes; max ${limits.maxFileCount} files / ${limits.maxRepoBytes} bytes)`,
      "repo_too_large",
    );
  }
}

async function maybeAnalyze(
  worktree: string,
  event: AnalysisRequestedEvent,
  files: Map<string, string>,
): Promise<AnalysisRun | undefined> {
  try {
    const ingested = await listIngestedFiles(worktree);
    const analysisFiles = await loadAnalysisContents(
      worktree,
      analysisFilesFromIngest(ingested, files),
    );
    return await createDefaultAnalysisPipeline().analyze(
      {
        repositoryFullName: event.payload.repo_full_name,
        commitSha: event.payload.commit_sha,
        ref: event.payload.ref,
      },
      analysisFiles,
    );
  } catch {
    return undefined;
  }
}

export async function runSecurityScan(
  event: AnalysisRequestedEvent,
  worktree: string,
  limits: ScanLimits,
  pipeline: SecurityPipeline = createDefaultSecurityPipeline(),
): Promise<ScanJobResult> {
  const loaded = await loadScanFiles(worktree, limits.maxFileBytes);
  assertWithinLimits(loaded.fileCount, loaded.byteSize, limits);

  const analysis = await maybeAnalyze(worktree, event, loaded.files);
  const extras: {
    repositoryFullName: string;
    commitSha: string;
    analysis?: AnalysisRun;
  } = {
    repositoryFullName: event.payload.repo_full_name,
    commitSha: event.payload.commit_sha,
  };
  if (analysis !== undefined) {
    extras.analysis = analysis;
  }

  let vulnerabilities: VulnerabilityFinding[];
  try {
    const report = await pipeline.scan(securityContext(loaded.files, extras));
    vulnerabilities = report.findings;
  } catch (error) {
    const message = error instanceof Error ? error.message : "security scan failed";
    throw new WorkerError(message, "scan_failed", true);
  }

  const suggestions = suggestRemediations(vulnerabilities, loaded.files);
  return {
    findings: mapFindings(vulnerabilities, event.payload.analysis_run_id, suggestions),
    summaries: [buildProjectSummary(event, vulnerabilities)],
    vulnerabilityCount: vulnerabilities.length,
  };
}
