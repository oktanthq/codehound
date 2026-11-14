import { mkdir, rm } from "node:fs/promises";
import { dirname } from "node:path";
import {
  authenticatedCloneUrl,
  isFetchingGitCli,
  ProcessGitCli,
  type FetchingGitCli,
} from "../github/git.js";
import { WorkerError } from "./errors.js";
import { jobSecrets, redactWorkerText } from "./redact.js";
import type { AnalysisRequestedEvent } from "./types.js";

export function worktreePath(root: string, event: AnalysisRequestedEvent): string {
  return `${root.replace(/\/+$/, "")}/${event.org_id}/${event.project_id}/${event.payload.analysis_run_id}`;
}

export async function removeWorktree(path: string): Promise<void> {
  await rm(path, { recursive: true, force: true });
}

export async function cloneWithToken(options: {
  cloneUrl: string;
  token: string;
  sha: string;
  destination: string;
  git?: FetchingGitCli;
}): Promise<void> {
  const git = options.git ?? new ProcessGitCli();
  if (!isFetchingGitCli(git) || typeof git.cloneAtSha !== "function") {
    throw new WorkerError("Git client cannot clone a commit SHA", "clone_failed");
  }
  const url = authenticatedCloneUrl(options.cloneUrl, options.token);
  const secrets = jobSecrets(options.token, url);
  await mkdir(dirname(options.destination), { recursive: true });
  await rm(options.destination, { recursive: true, force: true });
  try {
    await git.cloneAtSha({
      url,
      destination: options.destination,
      sha: options.sha,
      secrets,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "git clone failed";
    throw new WorkerError(redactWorkerText(message, secrets), "clone_failed", true);
  }
}

export async function cloneJobWorktree(
  event: AnalysisRequestedEvent,
  destination: string,
  git?: FetchingGitCli,
): Promise<void> {
  await cloneWithToken({
    cloneUrl: event.payload.clone_url,
    token: event.payload.access.token,
    sha: event.payload.commit_sha,
    destination,
    ...(git !== undefined ? { git } : {}),
  });
}
