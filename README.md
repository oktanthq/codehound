# Codehound

Codehound is an AI-powered code intelligence engine. It combines retrieval-augmented generation (RAG), static code analysis, and a Code Intelligence Model (CIM) to build a persistent, queryable understanding of software systems.

It analyzes repositories to extract ASTs, dependencies, call graphs, component relationships, data flows, architecture, and business rules. That model is exposed to coding agents through MCP and used for context-aware PR reviews, code-change suggestions, and vulnerability assessment.

## System overview

The engine is a TypeScript library. Callers import from the package root (or a module under `src/`) rather than talking to GitHub, parsers, embeddings, or vulnerability feeds directly.

1. **GitHub integration** (`src/github`) authenticates as a GitHub App, discovers and authorizes repositories, clones or incrementally updates worktrees, tracks branches, and handles webhooks.
2. **Code analysis** (`src/analysis`) runs language adapters over ingested files. The TypeScript/JavaScript adapter uses the compiler API to extract symbols, imports, calls, types, HTTP endpoints, data flow, and components.
3. **RAG** (`src/rag`) chunks those documents, embeds them, and retrieves with semantic search, BM25, and hybrid reciprocal-rank fusion.
4. **CIM** (`src/cim`) turns an analysis run into a versioned entity/relation graph (files, symbols, components, layers, rules) with a query layer for impact analysis.
5. **MCP server** (`src/mcp`) exposes that graph and retrieval over JSON-RPC 2.0 stdio as `codehound_*` tools.
6. **PR review** (`src/review`) ingests a pull request, scans the diff, classifies findings, and can publish a GitHub review.
7. **Change suggestions** (`src/suggestions`) map findings to local rewrites, emit unified diffs, and validate them against dependency, architecture, and rule guards.
8. **Vulnerability assessment** (`src/security`) runs a pipeline of scanners (SAST, dependency advisories, secrets, auth, taint/data-flow, injection, insecure APIs, security rules, cross-component tracing), classifies severity, suggests remediations, and merges findings into PR reviews.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for layout and design rules, [docs/queue-contract.md](docs/queue-contract.md) for the `analysis.requested` job schema, and [docs/PROGRESS.md](docs/PROGRESS.md) for completed issues.

## Stack

TypeScript on Node.js 20+. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for why this stack was chosen.

## Requirements

- Node.js 20 or later (22 recommended; see `.nvmrc`)
- npm 10 or later

## Setup

```bash
npm install
cp .env.example .env
```

Fill GitHub App credentials in `.env` for live GitHub calls. Credentials are read from the environment only; never commit secrets. Default tests stay offline: they mock GitHub HTTP or talk to a local server. They do not need a real App.

| Variable                               | Required                          | Purpose                                                                                             |
| -------------------------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------- |
| `GITHUB_APP_ID`                        | yes (live App / webhook server)   | GitHub App identifier used as the JWT issuer                                                        |
| `GITHUB_APP_PRIVATE_KEY`               | yes (live App / webhook server)   | PEM private key, or base64-encoded PEM                                                              |
| `GITHUB_APP_CLIENT_ID`                 | no                                | OAuth client id for later user flows                                                                |
| `GITHUB_APP_CLIENT_SECRET`             | no                                | OAuth client secret                                                                                 |
| `GITHUB_APP_WEBHOOK_SECRET`            | yes (webhook server / live tests) | Webhook `X-Hub-Signature-256` secret                                                                |
| `GITHUB_API_URL`                       | no                                | Defaults to `https://api.github.com`                                                                |
| `CODEHOUND_INGEST_ROOT`                | no                                | Directory for cloned worktrees                                                                      |
| `CODEHOUND_PORT` / `PORT`              | no                                | Webhook server listen port (default `3000`). `PORT` is the worker health port when running `worker` |
| `GITHUB_TEST_REPO`                     | live suite only                   | Sandbox `owner/name` for `npm run test:live`                                                        |
| `GITHUB_TEST_INSTALLATION_ID`          | live suite only                   | Optional installation id (otherwise listed)                                                         |
| `GITHUB_TEST_PULL_NUMBER`              | live suite only                   | Optional open PR (otherwise the first open PR)                                                      |
| `CODEHOUND_DATABASE_URL`               | yes (worker)                      | Supabase Postgres URI that bypasses RLS. Fallbacks: `SUPABASE_DB_URL`, `DATABASE_URL`               |
| `SUPABASE_URL`                         | no                                | Project URL (reserved; worker writes through Postgres)                                              |
| `SUPABASE_SERVICE_ROLE_KEY`            | no                                | Service role JWT (reserved; do not expose to browsers)                                              |
| `CODEHOUND_QUEUE_NAME`                 | no                                | pgmq queue (default `oktant_analysis`)                                                              |
| `CODEHOUND_VISIBILITY_TIMEOUT_SECONDS` | no                                | `pgmq.read` visibility timeout (default `600`)                                                      |
| `CODEHOUND_POLL_INTERVAL_MS`           | no                                | Idle poll interval (default `2000`)                                                                 |
| `CODEHOUND_MAX_ATTEMPTS`               | no                                | Fail the run after this many reads (default `3`)                                                    |
| `CODEHOUND_JOB_TIMEOUT_MS`             | no                                | Per-scan wall clock cap (default `600000`)                                                          |
| `CODEHOUND_MAX_FILE_COUNT`             | no                                | Scan abort threshold (default `10000`)                                                              |
| `CODEHOUND_MAX_REPO_BYTES`             | no                                | Scan abort threshold (default `104857600`)                                                          |
| `CODEHOUND_MAX_FILE_BYTES`             | no                                | Skip individual files larger than this (default `524288`)                                           |
| `CODEHOUND_HEALTH_PORT`                | no                                | Health bind port (default `8080`; `PORT` fallback)                                                  |

`GITHUB_APP_PRIVATE_KEY` may contain literal newlines, escaped `\n` sequences, or a base64-encoded PEM. PKCS#1 (`BEGIN RSA PRIVATE KEY`) and PKCS#8 (`BEGIN PRIVATE KEY`) are both accepted.

## Webhook server

`src/server/webhooks.ts` is an HTTP entry point. `POST /webhooks/github` reads the raw body, verifies `X-Hub-Signature-256` through `WebhookHandler`, returns **401** for a bad signature, **202** for accepted or duplicate deliveries, and dispatches `pull_request` events (`opened`, `synchronize`, `reopened`, `ready_for_review`) to ingestion and review.

```bash
npm run build
npm start
# or: npm run serve
# or: node dist/cli.js serve
```

`codehound serve` after `npm run build` (or `npx codehound serve`) is the same command. Point the GitHub App webhook URL at `http://<host>:<CODEHOUND_PORT>/webhooks/github`. Production GitHub App webhooks belong on Core, not this process.

## Analysis worker

Oktant Core enqueues `analysis.requested` on pgmq. Codehound never receives those jobs over HTTP. The worker reads the queue, clones the customer repo at `commit_sha` with the short-lived installation token in the payload (never a GitHub App private key), runs `createDefaultSecurityPipeline()`, writes `analysis_runs` / `findings` / `project_summaries`, and deletes the worktree.

The job JSON is frozen in [docs/queue-contract.md](docs/queue-contract.md) so Core can be built against the same schema.

```bash
cp .env.example .env
# set CODEHOUND_DATABASE_URL to the Supabase pooler URI (service role / postgres user)
npm run build
npm run worker
# or: node dist/cli.js worker
```

`GET /health` and `GET /healthz` listen on `CODEHOUND_HEALTH_PORT` (default `8080`) for Fly.io / Railway. Tokens are redacted in logs and `analysis_runs.error_message`. Repositories over `CODEHOUND_MAX_FILE_COUNT` or `CODEHOUND_MAX_REPO_BYTES` fail with `repo_too_large`.

Docker (Node 22 + git):

```bash
docker build -t codehound .
docker run --env-file .env -p 8080:8080 codehound
```

This repository does not apply Supabase migrations. Enable `pgmq` and the analysis tables from Core. Default tests mock the database and do not connect to a live project.

## Scripts

```bash
npm test            # offline suite (excludes live GitHub tests)
npm run test:live   # opt-in live GitHub suite; skips without credentials
npm run test:watch  # vitest in watch mode
npm run typecheck   # TypeScript without emitting
npm run lint        # ESLint
npm run format      # Prettier write
npm run format:check
npm run build       # emit dist/ (required for npm start)
npm start           # webhook server (`codehound serve`)
npm run serve       # alias for npm start
npm run worker      # pgmq analysis worker (`codehound worker`)
```

`npm run test:live` uses `createFetchHttpClient` against the real GitHub API. It is skipped unless `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_WEBHOOK_SECRET`, and `GITHUB_TEST_REPO` are set. When those are present it mints an installation token, lists repositories, ingests a pull request, and publishes a `COMMENT` review on the sandbox repo.

## Interfaces that still need hosted backends

These seams are implemented locally so the library and tests run without external credentials. Swap the implementation; keep the type.

| Interface                          | Local implementation                                               | Hosted backend when credentials exist                     |
| ---------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------- |
| `Embedder`                         | `HashingEmbedder`                                                  | Remote embedding API                                      |
| `VectorStore`                      | `InMemoryVectorStore`                                              | Hosted vector index                                       |
| `CimStore`                         | `InMemoryCimStore`                                                 | Postgres (or equivalent)                                  |
| `AnalysisStore`                    | `InMemoryAnalysisStore`                                            | Durable analysis store                                    |
| `AdvisoryDatabase`                 | `LocalAdvisoryDatabase`                                            | OSV, GitHub Advisory, or similar feed                     |
| GitHub HTTP client                 | `createFetchHttpClient` against a local server in default tests    | Live GitHub App installation tokens (`npm run test:live`) |
| Change / remediation generation    | Local line rewrites (`generateSuggestions`, `suggestRemediations`) | Hosted generation API                                     |
| Metadata / selection / pull stores | In-memory maps                                                     | Durable repository metadata                               |
| Language adapters                  | TypeScript and JavaScript                                          | Additional language workers behind `LanguageAdapter`      |

## Status

Linear milestones through Vulnerability Assessment (OKT-21 through OKT-120) are implemented on `dev`. OKT-30 is an archived duplicate of OKT-31 and was skipped. Completed issues are listed in [docs/PROGRESS.md](docs/PROGRESS.md).
