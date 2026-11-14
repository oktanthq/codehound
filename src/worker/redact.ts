import { redactSecrets } from "../github/errors.js";

const TOKEN_PATTERNS: readonly RegExp[] = [
  /ghs_[A-Za-z0-9_]{8,}/g,
  /gho_[A-Za-z0-9_]{8,}/g,
  /github_pat_[A-Za-z0-9_]{8,}/g,
  /glpat-[A-Za-z0-9_-]{8,}/g,
  /x-access-token:[^@\s/]+/gi,
];

export function jobSecrets(token: string, cloneUrl?: string): string[] {
  const secrets = [token];
  if (cloneUrl !== undefined && cloneUrl.length > 0) {
    secrets.push(cloneUrl);
  }
  if (token.length > 0) {
    secrets.push(`x-access-token:${token}`);
  }
  return secrets.filter((secret) => secret.length > 0);
}

export function redactWorkerText(value: string, secrets: readonly string[] = []): string {
  let redacted = redactSecrets(value, secrets);
  for (const pattern of TOKEN_PATTERNS) {
    redacted = redacted.replace(new RegExp(pattern.source, pattern.flags), "[redacted]");
  }
  return redacted;
}
