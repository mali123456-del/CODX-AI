import {
  pgTable,
  text,
  integer,
  boolean,
  doublePrecision,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    passwordHash: text('password_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('users_email_idx').on(t.email)],
);

export const tenants = pgTable(
  'tenants',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    dailyBudgetUsd: doublePrecision('daily_budget_usd'),
    monthlyBudgetUsd: doublePrecision('monthly_budget_usd'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('tenants_slug_idx').on(t.slug)],
);

export const memberships = pgTable(
  'memberships',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('memberships_tenant_user_idx').on(t.tenantId, t.userId),
    index('memberships_user_idx').on(t.userId),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('sessions_token_hash_idx').on(t.tokenHash)],
);

export const apiTokens = pgTable(
  'api_tokens',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    prefixLabel: text('prefix_label').notNull(),
    tokenHash: text('token_hash').notNull(),
    scopes: jsonb('scopes').$type<string[]>().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('api_tokens_hash_idx').on(t.tokenHash),
    index('api_tokens_tenant_idx').on(t.tenantId),
  ],
);

export const projects = pgTable(
  'projects',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').default('').notNull(),
    connectionType: text('connection_type').notNull(),
    rootPath: text('root_path'),
    githubRepo: text('github_repo'),
    githubBranch: text('github_branch'),
    instructions: text('instructions').default('').notNull(),
    preferredProvider: text('preferred_provider'),
    preferredModel: text('preferred_model'),
    indexStatus: text('index_status').default('not_indexed').notNull(),
    archived: boolean('archived').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('projects_tenant_idx').on(t.tenantId)],
);

export const conversations = pgTable(
  'conversations',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    mode: text('mode').default('ask').notNull(),
    provider: text('provider'),
    modelId: text('model_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('conversations_tenant_idx').on(t.tenantId),
    index('conversations_project_idx').on(t.projectId),
  ],
);

export const messages = pgTable(
  'messages',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    content: text('content').notNull(),
    provider: text('provider'),
    modelId: text('model_id'),
    tokenUsage: jsonb('token_usage').$type<Record<string, unknown>>(),
    citations: jsonb('citations').$type<Array<Record<string, unknown>>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('messages_conv_idx').on(t.tenantId, t.conversationId)],
);

export const attachments = pgTable(
  'attachments',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    messageId: text('message_id').references(() => messages.id, { onDelete: 'cascade' }),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    contentText: text('content_text'),
    sha256: text('sha256').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('attachments_conv_idx').on(t.tenantId, t.conversationId)],
);

export const providerConfigs = pgTable(
  'provider_configs',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    encryptedApiKey: text('encrypted_api_key').notNull(),
    maskedKey: text('masked_key').notNull(),
    baseUrl: text('base_url'),
    enabled: boolean('enabled').default(true).notNull(),
    defaultModelId: text('default_model_id'),
    lastVerifiedAt: timestamp('last_verified_at', { withTimezone: true }),
    lastError: text('last_error'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('provider_configs_tenant_provider_idx').on(t.tenantId, t.provider)],
);

export const modelRegistry = pgTable(
  'model_registry',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    modelId: text('model_id').notNull(),
    displayName: text('display_name').notNull(),
    available: boolean('available').default(true).notNull(),
    enabled: boolean('enabled').default(true).notNull(),
    contextWindow: integer('context_window'),
    maxOutputTokens: integer('max_output_tokens'),
    supportsTools: boolean('supports_tools').default(false).notNull(),
    supportsStreaming: boolean('supports_streaming').default(false).notNull(),
    supportsImages: boolean('supports_images').default(false).notNull(),
    supportsFiles: boolean('supports_files').default(false).notNull(),
    supportsStructuredOutput: boolean('supports_structured_output').default(false).notNull(),
    pricingJson: jsonb('pricing_json').$type<Record<string, unknown>>(),
    lastVerifiedAt: timestamp('last_verified_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('model_registry_tenant_prov_model_idx').on(t.tenantId, t.provider, t.modelId)],
);

export const apiUsage = pgTable(
  'api_usage',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
    taskId: text('task_id'),
    provider: text('provider').notNull(),
    modelId: text('model_id').notNull(),
    inputTokens: integer('input_tokens').notNull(),
    outputTokens: integer('output_tokens').notNull(),
    totalTokens: integer('total_tokens').notNull(),
    estimatedCostUsd: doublePrecision('estimated_cost_usd'),
    status: text('status').notNull(),
    errorCode: text('error_code'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('api_usage_tenant_created_idx').on(t.tenantId, t.createdAt)],
);

export const agentTasks = pgTable(
  'agent_tasks',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
    conversationId: text('conversation_id').references(() => conversations.id, { onDelete: 'set null' }),
    originalRequest: text('original_request').notNull(),
    provider: text('provider'),
    modelId: text('model_id'),
    mode: text('mode').notNull(),
    state: text('state').notNull(),
    currentPlan: jsonb('current_plan').$type<Record<string, unknown>>(),
    currentStepId: text('current_step_id'),
    resultSummary: text('result_summary'),
    errorMessage: text('error_message'),
    retryCount: integer('retry_count').default(0).notNull(),
    maxIterations: integer('max_iterations').default(12).notNull(),
    maxToolCalls: integer('max_tool_calls').default(40).notNull(),
    toolCallsUsed: integer('tool_calls_used').default(0).notNull(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('agent_tasks_tenant_state_idx').on(t.tenantId, t.state),
    index('agent_tasks_project_idx').on(t.projectId),
  ],
);

export const agentSteps = pgTable(
  'agent_steps',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    taskId: text('task_id').notNull().references(() => agentTasks.id, { onDelete: 'cascade' }),
    stepOrder: integer('step_order').notNull(),
    stepId: text('step_id').notNull(),
    objective: text('objective').notNull(),
    status: text('status').notNull(),
    observation: text('observation'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('agent_steps_task_idx').on(t.tenantId, t.taskId)],
);

export const toolCalls = pgTable(
  'tool_calls',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    taskId: text('task_id').notNull().references(() => agentTasks.id, { onDelete: 'cascade' }),
    stepId: text('step_id'),
    toolName: text('tool_name').notNull(),
    inputJson: jsonb('input_json').$type<Record<string, unknown>>().notNull(),
    outputJson: jsonb('output_json').$type<Record<string, unknown>>(),
    status: text('status').notNull(),
    idempotencyKey: text('idempotency_key'),
    durationMs: integer('duration_ms'),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('tool_calls_task_idx').on(t.tenantId, t.taskId)],
);

export const approvalRequests = pgTable(
  'approval_requests',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    taskId: text('task_id').notNull().references(() => agentTasks.id, { onDelete: 'cascade' }),
    stepId: text('step_id'),
    actionType: text('action_type').notNull(),
    riskLevel: text('risk_level').notNull(),
    summary: text('summary').notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull(),
    status: text('status').default('pending').notNull(),
    decidedBy: text('decided_by').references(() => users.id, { onDelete: 'set null' }),
    decisionNote: text('decision_note'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('approval_requests_task_idx').on(t.tenantId, t.taskId)],
);

export const checkpoints = pgTable(
  'checkpoints',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    taskId: text('task_id').references(() => agentTasks.id, { onDelete: 'set null' }),
    label: text('label').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('checkpoints_project_idx').on(t.tenantId, t.projectId)],
);

export const fileChanges = pgTable(
  'file_changes',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    checkpointId: text('checkpoint_id').references(() => checkpoints.id, { onDelete: 'cascade' }),
    taskId: text('task_id').references(() => agentTasks.id, { onDelete: 'set null' }),
    projectId: text('project_id').notNull().references(() => projects.id, { onDelete: 'cascade' }),
    relativePath: text('relative_path').notNull(),
    operation: text('operation').notNull(),
    beforeContent: text('before_content'),
    afterContent: text('after_content'),
    beforeHash: text('before_hash'),
    afterHash: text('after_hash'),
    unifiedDiff: text('unified_diff').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('file_changes_task_idx').on(t.tenantId, t.taskId)],
);

export const skills = pgTable(
  'skills',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    version: text('version').notNull(),
    description: text('description').notNull(),
    instructions: text('instructions').notNull(),
    permissions: jsonb('permissions').$type<string[]>().notNull(),
    enabled: boolean('enabled').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('skills_tenant_name_idx').on(t.tenantId, t.name)],
);

export const agentInstructions = pgTable(
  'agent_instructions',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    scope: text('scope').notNull(), // global | project | agent
    projectId: text('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    agentRole: text('agent_role'),
    content: text('content').notNull(),
    enabled: boolean('enabled').default(true).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('agent_instructions_tenant_idx').on(t.tenantId, t.scope)],
);

export const knowledgeDocuments = pgTable(
  'knowledge_documents',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    sourceType: text('source_type').notNull(),
    sourceUri: text('source_uri').notNull(),
    sha256: text('sha256').notNull(),
    chunkCount: integer('chunk_count').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('knowledge_docs_tenant_idx').on(t.tenantId, t.projectId)],
);

export const knowledgeChunks = pgTable(
  'knowledge_chunks',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    documentId: text('document_id')
      .notNull()
      .references(() => knowledgeDocuments.id, { onDelete: 'cascade' }),
    chunkIndex: integer('chunk_index').notNull(),
    content: text('content').notNull(),
    embeddingJson: jsonb('embedding_json').$type<number[]>(),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>(),
  },
  (t) => [index('knowledge_chunks_doc_idx').on(t.tenantId, t.documentId)],
);

export const datasets = pgTable(
  'datasets',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    version: integer('version').default(1).notNull(),
    recordCount: integer('record_count').default(0).notNull(),
    duplicateCount: integer('duplicate_count').default(0).notNull(),
    sensitiveFindingsCount: integer('sensitive_findings_count').default(0).notNull(),
    recordsJson: jsonb('records_json').$type<Array<Record<string, unknown>>>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('datasets_tenant_idx').on(t.tenantId)],
);

export const crawlJobs = pgTable(
  'crawl_jobs',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'set null' }),
    seedUrl: text('seed_url').notNull(),
    allowedDomains: jsonb('allowed_domains').$type<string[]>().notNull(),
    maxDepth: integer('max_depth').default(1).notNull(),
    maxPages: integer('max_pages').default(5).notNull(),
    status: text('status').notNull(),
    pagesCrawled: integer('pages_crawled').default(0).notNull(),
    resultsJson: jsonb('results_json').$type<Array<Record<string, unknown>>>().default([]).notNull(),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [index('crawl_jobs_tenant_idx').on(t.tenantId)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull().references(() => tenants.id, { onDelete: 'cascade' }),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id'),
    detailsJson: jsonb('details_json').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('audit_logs_tenant_created_idx').on(t.tenantId, t.createdAt)],
);
