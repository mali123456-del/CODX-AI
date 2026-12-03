import type {
  AgentMode,
  ApiScope,
  ModelCapabilities,
  ProviderId,
  RiskLevel,
  StructuredPlan,
  TaskState,
  TokenUsage,
} from '@codx/shared';

export interface UserRecord {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  createdAt: string;
}

export interface TenantRecord {
  id: string;
  name: string;
  slug: string;
  dailyBudgetUsd: number | null;
  monthlyBudgetUsd: number | null;
  createdAt: string;
}

export interface MembershipRecord {
  id: string;
  tenantId: string;
  userId: string;
  role: 'owner' | 'admin' | 'member';
  createdAt: string;
}

export interface SessionRecord {
  id: string;
  userId: string;
  tenantId: string;
  tokenHash: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface ApiTokenRecord {
  id: string;
  tenantId: string;
  userId: string;
  name: string;
  prefixLabel: string;
  tokenHash: string;
  scopes: ApiScope[];
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface ProjectRecord {
  id: string;
  tenantId: string;
  name: string;
  description: string;
  connectionType: 'local' | 'upload' | 'github';
  rootPath: string | null;
  githubRepo: string | null;
  githubBranch: string | null;
  instructions: string;
  preferredProvider: ProviderId | null;
  preferredModel: string | null;
  indexStatus: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationRecord {
  id: string;
  tenantId: string;
  userId: string;
  projectId: string | null;
  title: string;
  mode: AgentMode;
  provider: ProviderId | null;
  modelId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MessageCitation {
  documentId: string;
  title: string;
  sourceUri: string;
  chunkIndex: number;
  excerpt: string;
}

export interface MessageRecord {
  id: string;
  tenantId: string;
  conversationId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  provider: ProviderId | null;
  modelId: string | null;
  tokenUsage: TokenUsage | null;
  citations: MessageCitation[] | null;
  createdAt: string;
}

export interface AttachmentRecord {
  id: string;
  tenantId: string;
  conversationId: string;
  messageId: string | null;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  contentText: string | null;
  sha256: string;
  createdAt: string;
}

export interface ProviderConfigRecord {
  id: string;
  tenantId: string;
  provider: ProviderId;
  encryptedApiKey: string;
  maskedKey: string;
  baseUrl: string | null;
  enabled: boolean;
  defaultModelId: string | null;
  lastVerifiedAt: string | null;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ApiUsageRecord {
  id: string;
  tenantId: string;
  userId: string;
  projectId: string | null;
  taskId: string | null;
  provider: ProviderId;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number | null;
  status: 'success' | 'error';
  errorCode: string | null;
  createdAt: string;
}

export interface AgentTaskRecord {
  id: string;
  tenantId: string;
  userId: string;
  projectId: string | null;
  conversationId: string | null;
  originalRequest: string;
  provider: ProviderId | null;
  modelId: string | null;
  mode: AgentMode;
  state: TaskState;
  currentPlan: StructuredPlan | null;
  currentStepId: string | null;
  resultSummary: string | null;
  errorMessage: string | null;
  retryCount: number;
  maxIterations: number;
  maxToolCalls: number;
  toolCallsUsed: number;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AgentStepRecord {
  id: string;
  tenantId: string;
  taskId: string;
  stepOrder: number;
  stepId: string;
  objective: string;
  status: string;
  observation: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ToolCallRecord {
  id: string;
  tenantId: string;
  taskId: string;
  stepId: string | null;
  toolName: string;
  inputJson: Record<string, unknown>;
  outputJson: Record<string, unknown> | null;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'denied';
  idempotencyKey: string | null;
  durationMs: number | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface ApprovalRequestRecord {
  id: string;
  tenantId: string;
  taskId: string;
  stepId: string | null;
  actionType: string;
  riskLevel: RiskLevel;
  summary: string;
  payloadJson: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected';
  decidedBy: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface CheckpointRecord {
  id: string;
  tenantId: string;
  projectId: string;
  taskId: string | null;
  label: string;
  createdAt: string;
}

export interface FileChangeRecord {
  id: string;
  tenantId: string;
  checkpointId: string | null;
  taskId: string | null;
  projectId: string;
  relativePath: string;
  operation: 'create' | 'edit' | 'delete' | 'rename';
  beforeContent: string | null;
  afterContent: string | null;
  beforeHash: string | null;
  afterHash: string | null;
  unifiedDiff: string;
  createdAt: string;
}

export interface SkillRecord {
  id: string;
  tenantId: string;
  name: string;
  version: string;
  description: string;
  instructions: string;
  permissions: string[];
  enabled: boolean;
  createdAt: string;
}

export interface AgentInstructionRecord {
  id: string;
  tenantId: string;
  scope: 'global' | 'project' | 'agent';
  projectId: string | null;
  agentRole: string | null;
  content: string;
  enabled: boolean;
  updatedAt: string;
}

export interface KnowledgeDocumentRecord {
  id: string;
  tenantId: string;
  projectId: string | null;
  title: string;
  sourceType: 'upload' | 'crawl' | 'project';
  sourceUri: string;
  sha256: string;
  chunkCount: number;
  createdAt: string;
}

export interface KnowledgeChunkRecord {
  id: string;
  tenantId: string;
  documentId: string;
  chunkIndex: number;
  content: string;
  embedding: number[] | null;
  metadata: Record<string, unknown> | null;
}

export interface DatasetRecord {
  id: string;
  tenantId: string;
  projectId: string | null;
  name: string;
  version: number;
  recordCount: number;
  duplicateCount: number;
  sensitiveFindingsCount: number;
  records: Array<Record<string, unknown>>;
  createdAt: string;
}

export interface CrawlJobRecord {
  id: string;
  tenantId: string;
  projectId: string | null;
  seedUrl: string;
  allowedDomains: string[];
  maxDepth: number;
  maxPages: number;
  status: 'queued' | 'running' | 'completed' | 'failed';
  pagesCrawled: number;
  results: Array<Record<string, unknown>>;
  errors: Array<Record<string, unknown>>;
  requestsIssued: number;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
}

export type CrawlJobUpdate = Partial<Pick<CrawlJobRecord, 'status' | 'pagesCrawled' | 'results' | 'errors' | 'requestsIssued' | 'errorMessage' | 'completedAt'>>;

export interface GgufModelRecord {
  id: string;
  tenantId: string;
  filename: string;
  filePath: string;
  sha256: string;
  sizeBytes: number;
  architecture: string | null;
  quantization: string | null;
  tensorCount: number | null;
  metadata: Record<string, unknown> | null;
  status: 'imported' | 'inspected' | 'compatible' | 'incompatible' | 'loaded' | 'inference_tested';
  compatibility: Record<string, unknown> | null;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  tenantId: string;
  userId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export interface CodxStore {
  readonly dialect: 'sqlite' | 'postgres';
  migrate(): Promise<void>;
  close(): Promise<void>;
  transaction<T>(fn: () => Promise<T> | T): Promise<T>;

  // Auth & Tenant
  createUserWithTenant(input: {
    email: string;
    name: string;
    passwordHash: string;
    tenantName: string;
    tenantSlug: string;
  }): Promise<{ user: UserRecord; tenant: TenantRecord; membership: MembershipRecord }>;
  getUserByEmail(email: string): Promise<UserRecord | null>;
  getUserById(userId: string): Promise<UserRecord | null>;
  getTenantById(tenantId: string): Promise<TenantRecord | null>;
  updateTenantBudgets(
    tenantId: string,
    budgets: { dailyBudgetUsd?: number | null; monthlyBudgetUsd?: number | null },
  ): Promise<TenantRecord>;
  listMembershipsForUser(userId: string): Promise<Array<MembershipRecord & { tenant: TenantRecord }>>;
  getMembership(tenantId: string, userId: string): Promise<MembershipRecord | null>;

  createSession(input: {
    userId: string;
    tenantId: string;
    tokenHash: string;
    expiresAt: string;
  }): Promise<SessionRecord>;
  getActiveSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null>;
  revokeSessionByTokenHash(tokenHash: string): Promise<void>;

  createApiToken(input: {
    tenantId: string;
    userId: string;
    name: string;
    prefixLabel: string;
    tokenHash: string;
    scopes: ApiScope[];
    expiresAt?: string | null;
  }): Promise<ApiTokenRecord>;
  listApiTokens(tenantId: string): Promise<ApiTokenRecord[]>;
  getActiveApiTokenByHash(tokenHash: string): Promise<ApiTokenRecord | null>;
  revokeApiToken(tenantId: string, tokenId: string): Promise<boolean>;

  // Projects
  createProject(input: {
    tenantId: string;
    name: string;
    description?: string;
    connectionType: 'local' | 'upload' | 'github';
    rootPath?: string | null;
    githubRepo?: string | null;
    githubBranch?: string | null;
    instructions?: string;
  }): Promise<ProjectRecord>;
  listProjects(tenantId: string, includeArchived?: boolean): Promise<ProjectRecord[]>;
  getProject(tenantId: string, projectId: string): Promise<ProjectRecord | null>;
  updateProject(
    tenantId: string,
    projectId: string,
    patch: Partial<{
      name: string;
      description: string;
      instructions: string;
      preferredProvider: ProviderId | null;
      preferredModel: string | null;
      indexStatus: string;
      archived: boolean;
      githubRepo: string | null;
      githubBranch: string | null;
    }>,
  ): Promise<ProjectRecord | null>;
  deleteProject(tenantId: string, projectId: string): Promise<boolean>;

  // Conversations & Messages
  createConversation(input: {
    tenantId: string;
    userId: string;
    projectId?: string | null;
    title: string;
    mode?: AgentMode;
    provider?: ProviderId | null;
    modelId?: string | null;
  }): Promise<ConversationRecord>;
  listConversations(tenantId: string, search?: string): Promise<ConversationRecord[]>;
  getConversation(tenantId: string, conversationId: string): Promise<ConversationRecord | null>;
  updateConversation(
    tenantId: string,
    conversationId: string,
    patch: Partial<{
      title: string;
      mode: AgentMode;
      provider: ProviderId | null;
      modelId: string | null;
      projectId: string | null;
    }>,
  ): Promise<ConversationRecord | null>;
  deleteConversation(tenantId: string, conversationId: string): Promise<boolean>;
  addMessage(input: {
    tenantId: string;
    conversationId: string;
    role: 'user' | 'assistant' | 'system';
    content: string;
    provider?: ProviderId | null;
    modelId?: string | null;
    tokenUsage?: TokenUsage | null;
    citations?: MessageCitation[] | null;
  }): Promise<MessageRecord>;
  listMessages(tenantId: string, conversationId: string): Promise<MessageRecord[]>;
  addAttachment(input: {
    tenantId: string;
    conversationId: string;
    messageId?: string | null;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    contentText?: string | null;
    sha256: string;
  }): Promise<AttachmentRecord>;
  listAttachments(tenantId: string, conversationId: string): Promise<AttachmentRecord[]>;

  // Providers, Model Registry & Usage
  upsertProviderConfig(input: {
    tenantId: string;
    provider: ProviderId;
    encryptedApiKey: string;
    maskedKey: string;
    baseUrl?: string | null;
    enabled?: boolean;
    defaultModelId?: string | null;
    lastVerifiedAt?: string | null;
    lastError?: string | null;
  }): Promise<ProviderConfigRecord>;
  getProviderConfig(tenantId: string, provider: ProviderId): Promise<ProviderConfigRecord | null>;
  listProviderConfigs(tenantId: string): Promise<ProviderConfigRecord[]>;
  deleteProviderConfig(tenantId: string, provider: ProviderId): Promise<boolean>;

  upsertModels(tenantId: string, models: ModelCapabilities[]): Promise<void>;
  listModels(tenantId: string, provider?: ProviderId): Promise<ModelCapabilities[]>;
  setModelEnabled(
    tenantId: string,
    provider: ProviderId,
    modelId: string,
    enabled: boolean,
  ): Promise<boolean>;

  recordApiUsage(input: Omit<ApiUsageRecord, 'id' | 'createdAt'>): Promise<ApiUsageRecord>;
  listApiUsage(tenantId: string, limit?: number): Promise<ApiUsageRecord[]>;
  getUsageSummary(tenantId: string): Promise<{
    dailyCostUsd: number;
    monthlyCostUsd: number;
    totalTokens: number;
    requestCount: number;
  }>;

  // Agent Tasks, Steps, Tools, Approvals, Checkpoints
  createTask(input: {
    tenantId: string;
    userId: string;
    projectId?: string | null;
    conversationId?: string | null;
    originalRequest: string;
    provider?: ProviderId | null;
    modelId?: string | null;
    mode: AgentMode;
    maxIterations?: number;
    maxToolCalls?: number;
  }): Promise<AgentTaskRecord>;
  getTask(tenantId: string, taskId: string): Promise<AgentTaskRecord | null>;
  listTasks(tenantId: string, projectId?: string): Promise<AgentTaskRecord[]>;
  updateTask(
    tenantId: string,
    taskId: string,
    patch: Partial<{
      state: TaskState;
      currentPlan: StructuredPlan | null;
      currentStepId: string | null;
      resultSummary: string | null;
      errorMessage: string | null;
      retryCount: number;
      toolCallsUsed: number;
      startedAt: string | null;
      completedAt: string | null;
    }>,
  ): Promise<AgentTaskRecord | null>;

  upsertTaskSteps(
    tenantId: string,
    taskId: string,
    steps: Array<{ stepOrder: number; stepId: string; objective: string; status: string; observation?: string | null }>,
  ): Promise<AgentStepRecord[]>;
  listTaskSteps(tenantId: string, taskId: string): Promise<AgentStepRecord[]>;

  createToolCall(input: {
    tenantId: string;
    taskId: string;
    stepId?: string | null;
    toolName: string;
    inputJson: Record<string, unknown>;
    outputJson?: Record<string, unknown> | null;
    status: ToolCallRecord['status'];
    idempotencyKey?: string | null;
    durationMs?: number | null;
    errorMessage?: string | null;
  }): Promise<ToolCallRecord>;
  updateToolCall(
    tenantId: string,
    toolCallId: string,
    patch: Partial<{
      outputJson: Record<string, unknown> | null;
      status: ToolCallRecord['status'];
      durationMs: number | null;
      errorMessage: string | null;
    }>,
  ): Promise<ToolCallRecord | null>;
  listToolCalls(tenantId: string, taskId: string): Promise<ToolCallRecord[]>;
  findToolCallByIdempotencyKey(
    tenantId: string,
    taskId: string,
    idempotencyKey: string,
  ): Promise<ToolCallRecord | null>;

  createApprovalRequest(input: {
    tenantId: string;
    taskId: string;
    stepId?: string | null;
    actionType: string;
    riskLevel: RiskLevel;
    summary: string;
    payloadJson: Record<string, unknown>;
  }): Promise<ApprovalRequestRecord>;
  listApprovalRequests(tenantId: string, taskId: string): Promise<ApprovalRequestRecord[]>;
  decideApprovalRequest(
    tenantId: string,
    approvalId: string,
    decision: { status: 'approved' | 'rejected'; decidedBy: string; note?: string },
  ): Promise<ApprovalRequestRecord | null>;

  createCheckpoint(input: {
    tenantId: string;
    projectId: string;
    taskId?: string | null;
    label: string;
  }): Promise<CheckpointRecord>;
  listCheckpoints(tenantId: string, projectId: string): Promise<CheckpointRecord[]>;
  getCheckpoint(tenantId: string, checkpointId: string): Promise<CheckpointRecord | null>;

  recordFileChange(input: Omit<FileChangeRecord, 'id' | 'createdAt'>): Promise<FileChangeRecord>;
  listFileChangesForCheckpoint(tenantId: string, checkpointId: string): Promise<FileChangeRecord[]>;
  listFileChangesForTask(tenantId: string, taskId: string): Promise<FileChangeRecord[]>;

  // Skills & Instructions
  upsertSkill(input: Omit<SkillRecord, 'id' | 'createdAt'>): Promise<SkillRecord>;
  listSkills(tenantId: string): Promise<SkillRecord[]>;
  setSkillEnabled(tenantId: string, skillId: string, enabled: boolean): Promise<boolean>;

  upsertInstruction(input: Omit<AgentInstructionRecord, 'id' | 'updatedAt'>): Promise<AgentInstructionRecord>;
  listInstructions(tenantId: string, projectId?: string): Promise<AgentInstructionRecord[]>;

  // Knowledge, Datasets, Crawler, GGUF, Audit
  createKnowledgeDocument(input: {
    tenantId: string;
    projectId?: string | null;
    title: string;
    sourceType: 'upload' | 'crawl' | 'project';
    sourceUri: string;
    sha256: string;
    chunks: Array<{ chunkIndex: number; content: string; embedding?: number[] | null; metadata?: Record<string, unknown> | null }>;
  }): Promise<KnowledgeDocumentRecord>;
  listKnowledgeDocuments(tenantId: string, projectId?: string): Promise<KnowledgeDocumentRecord[]>;
  deleteKnowledgeDocument(tenantId: string, documentId: string): Promise<boolean>;
  searchKnowledgeChunks(
    tenantId: string,
    query: string,
    options?: { projectId?: string; queryEmbedding?: number[]; limit?: number },
  ): Promise<Array<KnowledgeChunkRecord & { documentTitle: string; sourceUri: string; score: number }>>;

  createDataset(input: Omit<DatasetRecord, 'id' | 'createdAt'>): Promise<DatasetRecord>;
  listDatasets(tenantId: string): Promise<DatasetRecord[]>;
  deleteDataset(tenantId: string, datasetId: string): Promise<boolean>;

  createCrawlJob(input: {
    tenantId: string;
    projectId?: string | null;
    seedUrl: string;
    allowedDomains: string[];
    maxDepth: number;
    maxPages: number;
  }): Promise<CrawlJobRecord>;
  updateCrawlJob(
    tenantId: string,
    jobId: string,
    patch: Partial<{
      status: CrawlJobRecord['status'];
      pagesCrawled: number;
      results: Array<Record<string, unknown>>;
      errors: Array<Record<string, unknown>>;
      requestsIssued: number;
      errorMessage: string | null;
      completedAt: string | null;
    }>,
  ): Promise<CrawlJobRecord | null>;
  listCrawlJobs(tenantId: string): Promise<CrawlJobRecord[]>;

  createGgufModel(input: Omit<GgufModelRecord, 'id' | 'createdAt'>): Promise<GgufModelRecord>;
  listGgufModels(tenantId: string): Promise<GgufModelRecord[]>;
  getGgufModel(tenantId: string, modelRecordId: string): Promise<GgufModelRecord | null>;

  appendAuditLog(input: {
    tenantId: string;
    userId?: string | null;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    details?: Record<string, unknown> | null;
  }): Promise<AuditLogRecord>;
  listAuditLogs(tenantId: string, limit?: number): Promise<AuditLogRecord[]>;
}
