export const name = "codehound";
export const version = "0.1.0";

export {
  GitHubApp,
  GitHubAppError,
  RepositoryAuthorizer,
  RepositoryDiscovery,
  RepositoryIngestor,
  IncrementalIngestor,
  InMemorySelectionStore,
  BranchTracker,
  InMemoryRefStore,
  WebhookHandler,
  loadGitHubAppConfig,
  loadWebhookServerConfig,
  createGitHubAppJwt,
  InstallationTokenClient,
  detectFile,
  summarizeLanguages,
  InMemoryMetadataStore,
  RetryingIngestor,
  RetryingIncrementalIngestor,
  InMemoryIngestJobStore,
} from "./github/index.js";

export {
  AdapterRegistry,
  AnalysisPipeline,
  InMemoryAnalysisStore,
  TypeScriptLanguageAdapter,
  analysisFilesFromIngest,
  createDefaultAnalysisPipeline,
  loadAnalysisContents,
  detectFrameworks,
  isTargetLanguage,
  TARGET_LANGUAGES,
} from "./analysis/index.js";

export {
  chunkDocument,
  chunkSource,
  EmbeddingPipeline,
  HashingEmbedder,
  HybridRetriever,
  InMemoryVectorStore,
  IncrementalIndexer,
  KeywordIndex,
  SemanticSearcher,
  SymbolAwareRetriever,
  FilteringRetriever,
  RerankingRetriever,
  evaluateRetriever,
} from "./rag/index.js";

export {
  CodeIntelligenceModel,
  CimQueryLayer,
  InMemoryCimStore,
  ingestAnalysisRun,
  persistNewVersion,
} from "./cim/index.js";

export {
  IntelligenceHost,
  McpServer,
  MCP_PROTOCOL_VERSION,
  TOOL_CATALOG,
  listenStdio,
} from "./mcp/index.js";

export {
  InMemoryPullStore,
  PullRequestIngestor,
  GitHubReviewPublisher,
  analyzePullDiff,
  analyzePullImpact,
  detectCodeSmells,
  detectBadPractices,
  parsePatch,
  retrieveChangedCodeContext,
  reviewPull,
  reviewPullWithContext,
} from "./review/index.js";

export {
  generateSuggestions,
  attachSuggestionsToReport,
  unifiedDiff,
} from "./suggestions/index.js";

export {
  GITHUB_WEBHOOK_PATH,
  closeServer,
  createGitHubWebhookServer,
  createPullRequestDispatcher,
  createWebhookRuntime,
  listenServer,
  startWebhookServerFromEnv,
} from "./server/index.js";

export {
  createDefaultSecurityPipeline,
  pipelineStages as securityPipelineStages,
  SecurityPipeline,
  securityContext,
  makeVulnerability,
  mergeSecurityIntoReview,
  suggestRemediations,
} from "./security/index.js";

export {
  ANALYSIS_PROVIDERS,
  ANALYSIS_REQUESTED_TYPE,
  ANALYSIS_REQUESTED_VERSION,
  ANALYSIS_TRIGGERS,
  ANALYSIS_TYPES,
  WorkerError,
  buildProjectSummary,
  mapFindings,
  mapVulnerabilityToFinding,
  parseAnalysisRequested,
  peekAnalysisRunId,
} from "./worker/index.js";

export type {
  AnalysisRequestedEvent,
  AnalysisRequestedPayload,
  FindingRow,
  ProjectSummaryRow,
} from "./worker/index.js";
