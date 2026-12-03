import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { ConflictError, type ApiScope, type ModelCapabilities, type ProviderId, type StructuredPlan } from '@codx/shared';
import type {
  AgentInstructionRecord,
  AgentStepRecord,
  AgentTaskRecord,
  ApiTokenRecord,
  ApiUsageRecord,
  ApprovalRequestRecord,
  AttachmentRecord,
  AuditLogRecord,
  CheckpointRecord,
  CodxStore,
  ConversationRecord,
  CrawlJobRecord,
  DatasetRecord,
  FileChangeRecord,
  GgufModelRecord,
  KnowledgeChunkRecord,
  KnowledgeDocumentRecord,
  MembershipRecord,
  MessageCitation,
  MessageRecord,
  ProjectRecord,
  ProviderConfigRecord,
  SessionRecord,
  SkillRecord,
  TenantRecord,
  ToolCallRecord,
  UserRecord,
} from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function nowIso(): string {
  return new Date().toISOString();
}

function uid(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i] ?? 0;
    const vb = b[i] ?? 0;
    dot += va * vb;
    na += va * va;
    nb += vb * vb;
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}

export class SqliteCodxStore implements CodxStore {
  public readonly dialect = 'sqlite' as const;
  private db: DatabaseSync;
  private inTx = false;

  constructor(dbPath: string) {
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA foreign_keys = ON;');
    if (dbPath !== ':memory:') {
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
  }

  async migrate(): Promise<void> {
    const sqlPath = path.resolve(__dirname, '../migrations/0001_initial_sqlite.sql');
    const sql = await fs.readFile(sqlPath, 'utf8');
    this.db.exec(sql);
  }

  async close(): Promise<void> {
    this.db.close();
  }

  async transaction<T>(fn: () => Promise<T> | T): Promise<T> {
    if (this.inTx) {
      return await fn();
    }
    this.inTx = true;
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const result = await fn();
      this.db.exec('COMMIT;');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    } finally {
      this.inTx = false;
    }
  }

  // ==================== Auth & Tenants ====================

  async createUserWithTenant(input: {
    email: string;
    name: string;
    passwordHash: string;
    tenantName: string;
    tenantSlug: string;
  }): Promise<{ user: UserRecord; tenant: TenantRecord; membership: MembershipRecord }> {
    const emailNorm = input.email.trim().toLowerCase();
    const existing = await this.getUserByEmail(emailNorm);
    if (existing) {
      throw new ConflictError('An account with this email already exists');
    }

    return await this.transaction(() => {
      const createdAt = nowIso();
      const userId = uid('usr');
      const tenantId = uid('tnt');
      const membershipId = uid('mbr');

      this.db
        .prepare('INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(userId, emailNorm, input.name.trim(), input.passwordHash, createdAt);

      this.db
        .prepare('INSERT INTO tenants (id, name, slug, created_at) VALUES (?, ?, ?, ?)')
        .run(tenantId, input.tenantName.trim(), input.tenantSlug, createdAt);

      this.db
        .prepare('INSERT INTO memberships (id, tenant_id, user_id, role, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(membershipId, tenantId, userId, 'owner', createdAt);

      return {
        user: { id: userId, email: emailNorm, name: input.name.trim(), passwordHash: input.passwordHash, createdAt },
        tenant: {
          id: tenantId,
          name: input.tenantName.trim(),
          slug: input.tenantSlug,
          dailyBudgetUsd: null,
          monthlyBudgetUsd: null,
          createdAt,
        },
        membership: { id: membershipId, tenantId, userId, role: 'owner', createdAt },
      };
    });
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const row = this.db
      .prepare('SELECT id, email, name, password_hash, created_at FROM users WHERE email = ?')
      .get(email.trim().toLowerCase()) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      passwordHash: String(row.password_hash),
      createdAt: String(row.created_at),
    };
  }

  async getUserById(userId: string): Promise<UserRecord | null> {
    const row = this.db
      .prepare('SELECT id, email, name, password_hash, created_at FROM users WHERE id = ?')
      .get(userId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      passwordHash: String(row.password_hash),
      createdAt: String(row.created_at),
    };
  }

  async getTenantById(tenantId: string): Promise<TenantRecord | null> {
    const row = this.db
      .prepare('SELECT id, name, slug, daily_budget_usd, monthly_budget_usd, created_at FROM tenants WHERE id = ?')
      .get(tenantId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      name: String(row.name),
      slug: String(row.slug),
      dailyBudgetUsd: row.daily_budget_usd === null ? null : Number(row.daily_budget_usd),
      monthlyBudgetUsd: row.monthly_budget_usd === null ? null : Number(row.monthly_budget_usd),
      createdAt: String(row.created_at),
    };
  }

  async updateTenantBudgets(
    tenantId: string,
    budgets: { dailyBudgetUsd?: number | null; monthlyBudgetUsd?: number | null },
  ): Promise<TenantRecord> {
    const current = await this.getTenantById(tenantId);
    if (!current) {
      throw new Error('Tenant not found');
    }
    const daily = budgets.dailyBudgetUsd !== undefined ? budgets.dailyBudgetUsd : current.dailyBudgetUsd;
    const monthly = budgets.monthlyBudgetUsd !== undefined ? budgets.monthlyBudgetUsd : current.monthlyBudgetUsd;
    this.db
      .prepare('UPDATE tenants SET daily_budget_usd = ?, monthly_budget_usd = ? WHERE id = ?')
      .run(daily, monthly, tenantId);
    return { ...current, dailyBudgetUsd: daily, monthlyBudgetUsd: monthly };
  }

  async listMembershipsForUser(userId: string): Promise<Array<MembershipRecord & { tenant: TenantRecord }>> {
    const rows = this.db
      .prepare(
        `SELECT m.id, m.tenant_id, m.user_id, m.role, m.created_at,
                t.name AS t_name, t.slug AS t_slug, t.daily_budget_usd, t.monthly_budget_usd, t.created_at AS t_created_at
         FROM memberships m
         JOIN tenants t ON t.id = m.tenant_id
         WHERE m.user_id = ?`,
      )
      .all(userId) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      tenantId: String(r.tenant_id),
      userId: String(r.user_id),
      role: String(r.role) as MembershipRecord['role'],
      createdAt: String(r.created_at),
      tenant: {
        id: String(r.tenant_id),
        name: String(r.t_name),
        slug: String(r.t_slug),
        dailyBudgetUsd: r.daily_budget_usd === null ? null : Number(r.daily_budget_usd),
        monthlyBudgetUsd: r.monthly_budget_usd === null ? null : Number(r.monthly_budget_usd),
        createdAt: String(r.t_created_at),
      },
    }));
  }

  async getMembership(tenantId: string, userId: string): Promise<MembershipRecord | null> {
    const row = this.db
      .prepare('SELECT id, tenant_id, user_id, role, created_at FROM memberships WHERE tenant_id = ? AND user_id = ?')
      .get(tenantId, userId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      tenantId: String(row.tenant_id),
      userId: String(row.user_id),
      role: String(row.role) as MembershipRecord['role'],
      createdAt: String(row.created_at),
    };
  }

  async createSession(input: {
    userId: string;
    tenantId: string;
    tokenHash: string;
    expiresAt: string;
  }): Promise<SessionRecord> {
    const id = uid('ses');
    const createdAt = nowIso();
    this.db
      .prepare(
        'INSERT INTO sessions (id, user_id, tenant_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run(id, input.userId, input.tenantId, input.tokenHash, input.expiresAt, createdAt);
    return {
      id,
      userId: input.userId,
      tenantId: input.tenantId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
      createdAt,
    };
  }

  async getActiveSessionByTokenHash(tokenHash: string): Promise<SessionRecord | null> {
    const row = this.db
      .prepare(
        `SELECT id, user_id, tenant_id, token_hash, expires_at, revoked_at, created_at
         FROM sessions
         WHERE token_hash = ? AND revoked_at IS NULL AND expires_at > ?`,
      )
      .get(tokenHash, nowIso()) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      userId: String(row.user_id),
      tenantId: String(row.tenant_id),
      tokenHash: String(row.token_hash),
      expiresAt: String(row.expires_at),
      revokedAt: row.revoked_at ? String(row.revoked_at) : null,
      createdAt: String(row.created_at),
    };
  }

  async revokeSessionByTokenHash(tokenHash: string): Promise<void> {
    this.db.prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ?').run(nowIso(), tokenHash);
  }

  async createApiToken(input: {
    tenantId: string;
    userId: string;
    name: string;
    prefixLabel: string;
    tokenHash: string;
    scopes: ApiScope[];
    expiresAt?: string | null;
  }): Promise<ApiTokenRecord> {
    const id = uid('tok');
    const createdAt = nowIso();
    this.db
      .prepare(
        `INSERT INTO api_tokens (id, tenant_id, user_id, name, prefix_label, token_hash, scopes_json, expires_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.tenantId,
        input.userId,
        input.name,
        input.prefixLabel,
        input.tokenHash,
        JSON.stringify(input.scopes),
        input.expiresAt ?? null,
        createdAt,
      );
    return {
      id,
      tenantId: input.tenantId,
      userId: input.userId,
      name: input.name,
      prefixLabel: input.prefixLabel,
      tokenHash: input.tokenHash,
      scopes: input.scopes,
      expiresAt: input.expiresAt ?? null,
      revokedAt: null,
      lastUsedAt: null,
      createdAt,
    };
  }

  async listApiTokens(tenantId: string): Promise<ApiTokenRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM api_tokens WHERE tenant_id = ? ORDER BY created_at DESC')
      .all(tenantId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapApiToken(r));
  }

  async getActiveApiTokenByHash(tokenHash: string): Promise<ApiTokenRecord | null> {
    const now = nowIso();
    const row = this.db
      .prepare(
        `SELECT * FROM api_tokens
         WHERE token_hash = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)`,
      )
      .get(tokenHash, now) as Record<string, unknown> | undefined;
    if (!row) return null;
    this.db.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?').run(now, String(row.id));
    return this.mapApiToken(row);
  }

  async revokeApiToken(tenantId: string, tokenId: string): Promise<boolean> {
    const res = this.db
      .prepare('UPDATE api_tokens SET revoked_at = ? WHERE tenant_id = ? AND id = ? AND revoked_at IS NULL')
      .run(nowIso(), tenantId, tokenId);
    return res.changes > 0;
  }

  private mapApiToken(r: Record<string, unknown>): ApiTokenRecord {
    return {
      id: String(r.id),
      tenantId: String(r.tenant_id),
      userId: String(r.user_id),
      name: String(r.name),
      prefixLabel: String(r.prefix_label),
      tokenHash: String(r.token_hash),
      scopes: JSON.parse(String(r.scopes_json)) as ApiScope[],
      expiresAt: r.expires_at ? String(r.expires_at) : null,
      revokedAt: r.revoked_at ? String(r.revoked_at) : null,
      lastUsedAt: r.last_used_at ? String(r.last_used_at) : null,
      createdAt: String(r.created_at),
    };
  }

  // ==================== Projects ====================

  async createProject(input: {
    tenantId: string;
    name: string;
    description?: string;
    connectionType: 'local' | 'upload' | 'github';
    rootPath?: string | null;
    githubRepo?: string | null;
    githubBranch?: string | null;
    instructions?: string;
  }): Promise<ProjectRecord> {
    const id = uid('prj');
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO projects (id, tenant_id, name, description, connection_type, root_path, github_repo, github_branch, instructions, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.tenantId,
        input.name,
        input.description ?? '',
        input.connectionType,
        input.rootPath ?? null,
        input.githubRepo ?? null,
        input.githubBranch ?? null,
        input.instructions ?? '',
        now,
        now,
      );
    const created = await this.getProject(input.tenantId, id);
    if (!created) throw new Error('Failed to retrieve created project');
    return created;
  }

  async listProjects(tenantId: string, includeArchived = false): Promise<ProjectRecord[]> {
    const sql = includeArchived
      ? 'SELECT * FROM projects WHERE tenant_id = ? ORDER BY updated_at DESC'
      : 'SELECT * FROM projects WHERE tenant_id = ? AND archived = 0 ORDER BY updated_at DESC';
    const rows = this.db.prepare(sql).all(tenantId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapProject(r));
  }

  async getProject(tenantId: string, projectId: string): Promise<ProjectRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM projects WHERE tenant_id = ? AND id = ?')
      .get(tenantId, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapProject(row) : null;
  }

  async updateProject(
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
  ): Promise<ProjectRecord | null> {
    const existing = await this.getProject(tenantId, projectId);
    if (!existing) return null;
    const now = nowIso();
    this.db
      .prepare(
        `UPDATE projects
         SET name = ?, description = ?, instructions = ?, preferred_provider = ?, preferred_model = ?,
             index_status = ?, archived = ?, github_repo = ?, github_branch = ?, updated_at = ?
         WHERE tenant_id = ? AND id = ?`,
      )
      .run(
        patch.name ?? existing.name,
        patch.description ?? existing.description,
        patch.instructions ?? existing.instructions,
        patch.preferredProvider !== undefined ? patch.preferredProvider : existing.preferredProvider,
        patch.preferredModel !== undefined ? patch.preferredModel : existing.preferredModel,
        patch.indexStatus ?? existing.indexStatus,
        patch.archived !== undefined ? (patch.archived ? 1 : 0) : existing.archived ? 1 : 0,
        patch.githubRepo !== undefined ? patch.githubRepo : existing.githubRepo,
        patch.githubBranch !== undefined ? patch.githubBranch : existing.githubBranch,
        now,
        tenantId,
        projectId,
      );
    return await this.getProject(tenantId, projectId);
  }

  async deleteProject(tenantId: string, projectId: string): Promise<boolean> {
    const res = this.db.prepare('DELETE FROM projects WHERE tenant_id = ? AND id = ?').run(tenantId, projectId);
    return res.changes > 0;
  }

  private mapProject(r: Record<string, unknown>): ProjectRecord {
    return {
      id: String(r.id),
      tenantId: String(r.tenant_id),
      name: String(r.name),
      description: String(r.description),
      connectionType: String(r.connection_type) as ProjectRecord['connectionType'],
      rootPath: r.root_path ? String(r.root_path) : null,
      githubRepo: r.github_repo ? String(r.github_repo) : null,
      githubBranch: r.github_branch ? String(r.github_branch) : null,
      instructions: String(r.instructions),
      preferredProvider: r.preferred_provider ? (String(r.preferred_provider) as ProviderId) : null,
      preferredModel: r.preferred_model ? String(r.preferred_model) : null,
      indexStatus: String(r.index_status),
      archived: Boolean(r.archived),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  // ==================== Conversations & Messages ====================

  async createConversation(input: {
    tenantId: string;
    userId: string;
    projectId?: string | null;
    title: string;
    mode?: ConversationRecord['mode'];
    provider?: ProviderId | null;
    modelId?: string | null;
  }): Promise<ConversationRecord> {
    const id = uid('cnv');
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO conversations (id, tenant_id, user_id, project_id, title, mode, provider, model_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.tenantId,
        input.userId,
        input.projectId ?? null,
        input.title,
        input.mode ?? 'ask',
        input.provider ?? null,
        input.modelId ?? null,
        now,
        now,
      );
    const created = await this.getConversation(input.tenantId, id);
    if (!created) throw new Error('Failed to create conversation');
    return created;
  }

  async listConversations(tenantId: string, search?: string): Promise<ConversationRecord[]> {
    const rows = search
      ? (this.db
          .prepare('SELECT * FROM conversations WHERE tenant_id = ? AND title LIKE ? ORDER BY updated_at DESC')
          .all(tenantId, `%${search}%`) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM conversations WHERE tenant_id = ? ORDER BY updated_at DESC')
          .all(tenantId) as Array<Record<string, unknown>>);
    return rows.map((r) => this.mapConversation(r));
  }

  async getConversation(tenantId: string, conversationId: string): Promise<ConversationRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM conversations WHERE tenant_id = ? AND id = ?')
      .get(tenantId, conversationId) as Record<string, unknown> | undefined;
    return row ? this.mapConversation(row) : null;
  }

  async updateConversation(
    tenantId: string,
    conversationId: string,
    patch: Partial<{
      title: string;
      mode: ConversationRecord['mode'];
      provider: ProviderId | null;
      modelId: string | null;
      projectId: string | null;
    }>,
  ): Promise<ConversationRecord | null> {
    const existing = await this.getConversation(tenantId, conversationId);
    if (!existing) return null;
    const now = nowIso();
    this.db
      .prepare(
        `UPDATE conversations
         SET title = ?, mode = ?, provider = ?, model_id = ?, project_id = ?, updated_at = ?
         WHERE tenant_id = ? AND id = ?`,
      )
      .run(
        patch.title ?? existing.title,
        patch.mode ?? existing.mode,
        patch.provider !== undefined ? patch.provider : existing.provider,
        patch.modelId !== undefined ? patch.modelId : existing.modelId,
        patch.projectId !== undefined ? patch.projectId : existing.projectId,
        now,
        tenantId,
        conversationId,
      );
    return await this.getConversation(tenantId, conversationId);
  }

  private mapConversation(r: Record<string, unknown>): ConversationRecord {
    return {
      id: String(r.id),
      tenantId: String(r.tenant_id),
      userId: String(r.user_id),
      projectId: r.project_id ? String(r.project_id) : null,
      title: String(r.title),
      mode: String(r.mode) as ConversationRecord['mode'],
      provider: r.provider ? (String(r.provider) as ProviderId) : null,
      modelId: r.model_id ? String(r.model_id) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  async deleteConversation(tenantId: string, conversationId: string): Promise<boolean> {
    const result = this.db
      .prepare('DELETE FROM conversations WHERE tenant_id = ? AND id = ?')
      .run(tenantId, conversationId);
    return result.changes > 0;
  }

  async addMessage(input: {
    tenantId: string;
    conversationId: string;
    role: 'user' | 'assistant' | 'system';
    content: string;
    provider?: ProviderId | null;
    modelId?: string | null;
    tokenUsage?: MessageRecord['tokenUsage'];
    citations?: MessageCitation[] | null;
  }): Promise<MessageRecord> {
    const id = uid('msg');
    const createdAt = nowIso();
    this.db
      .prepare(
        `INSERT INTO messages (id, tenant_id, conversation_id, role, content, provider, model_id, token_usage_json, citations_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.tenantId,
        input.conversationId,
        input.role,
        input.content,
        input.provider ?? null,
        input.modelId ?? null,
        input.tokenUsage ? JSON.stringify(input.tokenUsage) : null,
        input.citations ? JSON.stringify(input.citations) : null,
        createdAt,
      );
    this.db
      .prepare('UPDATE conversations SET updated_at = ? WHERE tenant_id = ? AND id = ?')
      .run(createdAt, input.tenantId, input.conversationId);
    return {
      id,
      tenantId: input.tenantId,
      conversationId: input.conversationId,
      role: input.role,
      content: input.content,
      provider: input.provider ?? null,
      modelId: input.modelId ?? null,
      tokenUsage: input.tokenUsage ?? null,
      citations: input.citations ?? null,
      createdAt,
    };
  }

  async listMessages(tenantId: string, conversationId: string): Promise<MessageRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM messages WHERE tenant_id = ? AND conversation_id = ? ORDER BY created_at ASC')
      .all(tenantId, conversationId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      tenantId: String(r.tenant_id),
      conversationId: String(r.conversation_id),
      role: String(r.role) as MessageRecord['role'],
      content: String(r.content),
      provider: r.provider ? (String(r.provider) as ProviderId) : null,
      modelId: r.model_id ? String(r.model_id) : null,
      tokenUsage: r.token_usage_json ? JSON.parse(String(r.token_usage_json)) : null,
      citations: r.citations_json ? JSON.parse(String(r.citations_json)) : null,
      createdAt: String(r.created_at),
    }));
  }

  async addAttachment(input: {
    tenantId: string;
    conversationId: string;
    messageId?: string | null;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    contentText?: string | null;
    sha256: string;
  }): Promise<AttachmentRecord> {
    const id = uid('att');
    const createdAt = nowIso();
    this.db
      .prepare(
        `INSERT INTO attachments (id, tenant_id, conversation_id, message_id, filename, mime_type, size_bytes, content_text, sha256, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.tenantId,
        input.conversationId,
        input.messageId ?? null,
        input.filename,
        input.mimeType,
        input.sizeBytes,
        input.contentText ?? null,
        input.sha256,
        createdAt,
      );
    return {
      id,
      tenantId: input.tenantId,
      conversationId: input.conversationId,
      messageId: input.messageId ?? null,
      filename: input.filename,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      contentText: input.contentText ?? null,
      sha256: input.sha256,
      createdAt,
    };
  }

  async listAttachments(tenantId: string, conversationId: string): Promise<AttachmentRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM attachments WHERE tenant_id = ? AND conversation_id = ? ORDER BY created_at ASC')
      .all(tenantId, conversationId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      tenantId: String(r.tenant_id),
      conversationId: String(r.conversation_id),
      messageId: r.message_id ? String(r.message_id) : null,
      filename: String(r.filename),
      mimeType: String(r.mime_type),
      sizeBytes: Number(r.size_bytes),
      contentText: r.content_text ? String(r.content_text) : null,
      sha256: String(r.sha256),
      createdAt: String(r.created_at),
    }));
  }

  // ==================== Providers & Usage ====================

  async upsertProviderConfig(input: {
    tenantId: string;
    provider: ProviderId;
    encryptedApiKey: string;
    maskedKey: string;
    baseUrl?: string | null;
    enabled?: boolean;
    defaultModelId?: string | null;
    lastVerifiedAt?: string | null;
    lastError?: string | null;
  }): Promise<ProviderConfigRecord> {
    const existing = await this.getProviderConfig(input.tenantId, input.provider);
    const now = nowIso();
    if (existing) {
      this.db
        .prepare(
          `UPDATE provider_configs
           SET encrypted_api_key = ?, masked_key = ?, base_url = ?, enabled = ?, default_model_id = ?,
               last_verified_at = ?, last_error = ?, updated_at = ?
           WHERE tenant_id = ? AND provider = ?`,
        )
        .run(
          input.encryptedApiKey,
          input.maskedKey,
          input.baseUrl !== undefined ? input.baseUrl : existing.baseUrl,
          input.enabled !== undefined ? (input.enabled ? 1 : 0) : existing.enabled ? 1 : 0,
          input.defaultModelId !== undefined ? input.defaultModelId : existing.defaultModelId,
          input.lastVerifiedAt !== undefined ? input.lastVerifiedAt : existing.lastVerifiedAt,
          input.lastError !== undefined ? input.lastError : existing.lastError,
          now,
          input.tenantId,
          input.provider,
        );
    } else {
      const id = uid('prv');
      this.db
        .prepare(
          `INSERT INTO provider_configs (id, tenant_id, provider, encrypted_api_key, masked_key, base_url, enabled, default_model_id, last_verified_at, last_error, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.tenantId,
          input.provider,
          input.encryptedApiKey,
          input.maskedKey,
          input.baseUrl ?? null,
          input.enabled === false ? 0 : 1,
          input.defaultModelId ?? null,
          input.lastVerifiedAt ?? null,
          input.lastError ?? null,
          now,
          now,
        );
    }
    const updated = await this.getProviderConfig(input.tenantId, input.provider);
    if (!updated) throw new Error('Provider config upsert failed');
    return updated;
  }

  async getProviderConfig(tenantId: string, provider: ProviderId): Promise<ProviderConfigRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM provider_configs WHERE tenant_id = ? AND provider = ?')
      .get(tenantId, provider) as Record<string, unknown> | undefined;
    return row ? this.mapProviderConfig(row) : null;
  }

  async listProviderConfigs(tenantId: string): Promise<ProviderConfigRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM provider_configs WHERE tenant_id = ? ORDER BY provider ASC')
      .all(tenantId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapProviderConfig(r));
  }

  async deleteProviderConfig(tenantId: string, provider: ProviderId): Promise<boolean> {
    const res = this.db
      .prepare('DELETE FROM provider_configs WHERE tenant_id = ? AND provider = ?')
      .run(tenantId, provider);
    this.db.prepare('DELETE FROM model_registry WHERE tenant_id = ? AND provider = ?').run(tenantId, provider);
    return res.changes > 0;
  }

  private mapProviderConfig(r: Record<string, unknown>): ProviderConfigRecord {
    return {
      id: String(r.id),
      tenantId: String(r.tenant_id),
      provider: String(r.provider) as ProviderId,
      encryptedApiKey: String(r.encrypted_api_key),
      maskedKey: String(r.masked_key),
      baseUrl: r.base_url ? String(r.base_url) : null,
      enabled: Boolean(r.enabled),
      defaultModelId: r.default_model_id ? String(r.default_model_id) : null,
      lastVerifiedAt: r.last_verified_at ? String(r.last_verified_at) : null,
      lastError: r.last_error ? String(r.last_error) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  async upsertModels(tenantId: string, models: ModelCapabilities[]): Promise<void> {
    await this.transaction(() => {
      const stmt = this.db.prepare(
        `INSERT INTO model_registry (
          id, tenant_id, provider, model_id, display_name, available, enabled,
          context_window, max_output_tokens, supports_tools, supports_streaming,
          supports_images, supports_files, supports_structured_output, pricing_json, last_verified_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(tenant_id, provider, model_id) DO UPDATE SET
          display_name = excluded.display_name,
          available = excluded.available,
          context_window = excluded.context_window,
          max_output_tokens = excluded.max_output_tokens,
          supports_tools = excluded.supports_tools,
          supports_streaming = excluded.supports_streaming,
          supports_images = excluded.supports_images,
          supports_files = excluded.supports_files,
          supports_structured_output = excluded.supports_structured_output,
          pricing_json = excluded.pricing_json,
          last_verified_at = excluded.last_verified_at`,
      );
      for (const m of models) {
        stmt.run(
          uid('mdl'),
          tenantId,
          m.provider,
          m.modelId,
          m.displayName,
          m.available ? 1 : 0,
          m.enabled ? 1 : 0,
          m.contextWindow ?? null,
          m.maxOutputTokens ?? null,
          m.supportsTools ? 1 : 0,
          m.supportsStreaming ? 1 : 0,
          m.supportsImages ? 1 : 0,
          m.supportsFiles ? 1 : 0,
          m.supportsStructuredOutput ? 1 : 0,
          m.pricing ? JSON.stringify(m.pricing) : null,
          m.lastVerifiedAt ?? nowIso(),
        );
      }
    });
  }

  async listModels(tenantId: string, provider?: ProviderId): Promise<ModelCapabilities[]> {
    const rows = provider
      ? (this.db
          .prepare('SELECT * FROM model_registry WHERE tenant_id = ? AND provider = ? ORDER BY model_id ASC')
          .all(tenantId, provider) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM model_registry WHERE tenant_id = ? ORDER BY provider ASC, model_id ASC')
          .all(tenantId) as Array<Record<string, unknown>>);

    return rows.map((r) => ({
      provider: String(r.provider) as ProviderId,
      modelId: String(r.model_id),
      displayName: String(r.display_name),
      available: Boolean(r.available),
      enabled: Boolean(r.enabled),
      contextWindow: r.context_window === null ? undefined : Number(r.context_window),
      maxOutputTokens: r.max_output_tokens === null ? undefined : Number(r.max_output_tokens),
      supportsTools: Boolean(r.supports_tools),
      supportsStreaming: Boolean(r.supports_streaming),
      supportsImages: Boolean(r.supports_images),
      supportsFiles: Boolean(r.supports_files),
      supportsStructuredOutput: Boolean(r.supports_structured_output),
      pricing: r.pricing_json ? JSON.parse(String(r.pricing_json)) : undefined,
      lastVerifiedAt: r.last_verified_at ? String(r.last_verified_at) : undefined,
    }));
  }

  async setModelEnabled(
    tenantId: string,
    provider: ProviderId,
    modelId: string,
    enabled: boolean,
  ): Promise<boolean> {
    const res = this.db
      .prepare('UPDATE model_registry SET enabled = ? WHERE tenant_id = ? AND provider = ? AND model_id = ?')
      .run(enabled ? 1 : 0, tenantId, provider, modelId);
    return res.changes > 0;
  }

  async recordApiUsage(input: Omit<ApiUsageRecord, 'id' | 'createdAt'>): Promise<ApiUsageRecord> {
    const id = uid('usg');
    const createdAt = nowIso();
    this.db
      .prepare(
        `INSERT INTO api_usage (id, tenant_id, user_id, project_id, task_id, provider, model_id, input_tokens, output_tokens, total_tokens, estimated_cost_usd, status, error_code, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.tenantId,
        input.userId,
        input.projectId,
        input.taskId,
        input.provider,
        input.modelId,
        input.inputTokens,
        input.outputTokens,
        input.totalTokens,
        input.estimatedCostUsd,
        input.status,
        input.errorCode,
        createdAt,
      );
    return { ...input, id, createdAt };
  }

  async listApiUsage(tenantId: string, limit = 100): Promise<ApiUsageRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM api_usage WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(tenantId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      tenantId: String(r.tenant_id),
      userId: String(r.user_id),
      projectId: r.project_id ? String(r.project_id) : null,
      taskId: r.task_id ? String(r.task_id) : null,
      provider: String(r.provider) as ProviderId,
      modelId: String(r.model_id),
      inputTokens: Number(r.input_tokens),
      outputTokens: Number(r.output_tokens),
      totalTokens: Number(r.total_tokens),
      estimatedCostUsd: r.estimated_cost_usd === null ? null : Number(r.estimated_cost_usd),
      status: String(r.status) as ApiUsageRecord['status'],
      errorCode: r.error_code ? String(r.error_code) : null,
      createdAt: String(r.created_at),
    }));
  }

  async getUsageSummary(tenantId: string): Promise<{
    dailyCostUsd: number;
    monthlyCostUsd: number;
    totalTokens: number;
    requestCount: number;
  }> {
    const now = new Date();
    const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();

    const dayRow = this.db
      .prepare('SELECT COALESCE(SUM(estimated_cost_usd), 0) AS cost FROM api_usage WHERE tenant_id = ? AND created_at >= ?')
      .get(tenantId, dayStart) as { cost: number };
    const monthRow = this.db
      .prepare(
        'SELECT COALESCE(SUM(estimated_cost_usd), 0) AS cost, COALESCE(SUM(total_tokens), 0) AS tokens, COUNT(*) AS cnt FROM api_usage WHERE tenant_id = ? AND created_at >= ?',
      )
      .get(tenantId, monthStart) as { cost: number; tokens: number; cnt: number };

    return {
      dailyCostUsd: Number(dayRow.cost ?? 0),
      monthlyCostUsd: Number(monthRow.cost ?? 0),
      totalTokens: Number(monthRow.tokens ?? 0),
      requestCount: Number(monthRow.cnt ?? 0),
    };
  }

  // ==================== Agent Tasks ====================

  async createTask(input: {
    tenantId: string;
    userId: string;
    projectId?: string | null;
    conversationId?: string | null;
    originalRequest: string;
    provider?: ProviderId | null;
    modelId?: string | null;
    mode: AgentTaskRecord['mode'];
    maxIterations?: number;
    maxToolCalls?: number;
  }): Promise<AgentTaskRecord> {
    const id = uid('tsk');
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO agent_tasks (
          id, tenant_id, user_id, project_id, conversation_id, original_request,
          provider, model_id, mode, state, max_iterations, max_tool_calls, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.tenantId,
        input.userId,
        input.projectId ?? null,
        input.conversationId ?? null,
        input.originalRequest,
        input.provider ?? null,
        input.modelId ?? null,
        input.mode,
        'queued',
        input.maxIterations ?? 12,
        input.maxToolCalls ?? 40,
        now,
        now,
      );
    const created = await this.getTask(input.tenantId, id);
    if (!created) throw new Error('Task creation failed');
    return created;
  }

  async getTask(tenantId: string, taskId: string): Promise<AgentTaskRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM agent_tasks WHERE tenant_id = ? AND id = ?')
      .get(tenantId, taskId) as Record<string, unknown> | undefined;
    return row ? this.mapTask(row) : null;
  }

  async listTasks(tenantId: string, projectId?: string): Promise<AgentTaskRecord[]> {
    const rows = projectId
      ? (this.db
          .prepare('SELECT * FROM agent_tasks WHERE tenant_id = ? AND project_id = ? ORDER BY created_at DESC')
          .all(tenantId, projectId) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM agent_tasks WHERE tenant_id = ? ORDER BY created_at DESC')
          .all(tenantId) as Array<Record<string, unknown>>);
    return rows.map((r) => this.mapTask(r));
  }

  async updateTask(
    tenantId: string,
    taskId: string,
    patch: Partial<{
      state: AgentTaskRecord['state'];
      currentPlan: StructuredPlan | null;
      currentStepId: string | null;
      resultSummary: string | null;
      errorMessage: string | null;
      retryCount: number;
      toolCallsUsed: number;
      startedAt: string | null;
      completedAt: string | null;
    }>,
  ): Promise<AgentTaskRecord | null> {
    const existing = await this.getTask(tenantId, taskId);
    if (!existing) return null;
    const now = nowIso();
    this.db
      .prepare(
        `UPDATE agent_tasks
         SET state = ?, current_plan_json = ?, current_step_id = ?, result_summary = ?,
             error_message = ?, retry_count = ?, tool_calls_used = ?, started_at = ?, completed_at = ?, updated_at = ?
         WHERE tenant_id = ? AND id = ?`,
      )
      .run(
        patch.state ?? existing.state,
        patch.currentPlan !== undefined
          ? patch.currentPlan
            ? JSON.stringify(patch.currentPlan)
            : null
          : existing.currentPlan
            ? JSON.stringify(existing.currentPlan)
            : null,
        patch.currentStepId !== undefined ? patch.currentStepId : existing.currentStepId,
        patch.resultSummary !== undefined ? patch.resultSummary : existing.resultSummary,
        patch.errorMessage !== undefined ? patch.errorMessage : existing.errorMessage,
        patch.retryCount ?? existing.retryCount,
        patch.toolCallsUsed ?? existing.toolCallsUsed,
        patch.startedAt !== undefined ? patch.startedAt : existing.startedAt,
        patch.completedAt !== undefined ? patch.completedAt : existing.completedAt,
        now,
        tenantId,
        taskId,
      );
    return await this.getTask(tenantId, taskId);
  }

  private mapTask(r: Record<string, unknown>): AgentTaskRecord {
    return {
      id: String(r.id),
      tenantId: String(r.tenant_id),
      userId: String(r.user_id),
      projectId: r.project_id ? String(r.project_id) : null,
      conversationId: r.conversation_id ? String(r.conversation_id) : null,
      originalRequest: String(r.original_request),
      provider: r.provider ? (String(r.provider) as ProviderId) : null,
      modelId: r.model_id ? String(r.model_id) : null,
      mode: String(r.mode) as AgentTaskRecord['mode'],
      state: String(r.state) as AgentTaskRecord['state'],
      currentPlan: r.current_plan_json ? JSON.parse(String(r.current_plan_json)) : null,
      currentStepId: r.current_step_id ? String(r.current_step_id) : null,
      resultSummary: r.result_summary ? String(r.result_summary) : null,
      errorMessage: r.error_message ? String(r.error_message) : null,
      retryCount: Number(r.retry_count),
      maxIterations: Number(r.max_iterations),
      maxToolCalls: Number(r.max_tool_calls),
      toolCallsUsed: Number(r.tool_calls_used),
      startedAt: r.started_at ? String(r.started_at) : null,
      completedAt: r.completed_at ? String(r.completed_at) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    };
  }

  async upsertTaskSteps(
    tenantId: string,
    taskId: string,
    steps: Array<{ stepOrder: number; stepId: string; objective: string; status: string; observation?: string | null }>,
  ): Promise<AgentStepRecord[]> {
    const now = nowIso();
    await this.transaction(() => {
      this.db.prepare('DELETE FROM agent_steps WHERE tenant_id = ? AND task_id = ?').run(tenantId, taskId);
      const stmt = this.db.prepare(
        `INSERT INTO agent_steps (id, tenant_id, task_id, step_order, step_id, objective, status, observation, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const s of steps) {
        stmt.run(uid('stp'), tenantId, taskId, s.stepOrder, s.stepId, s.objective, s.status, s.observation ?? null, now, now);
      }
    });
    return await this.listTaskSteps(tenantId, taskId);
  }

  async listTaskSteps(tenantId: string, taskId: string): Promise<AgentStepRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM agent_steps WHERE tenant_id = ? AND task_id = ? ORDER BY step_order ASC')
      .all(tenantId, taskId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      tenantId: String(r.tenant_id),
      taskId: String(r.task_id),
      stepOrder: Number(r.step_order),
      stepId: String(r.step_id),
      objective: String(r.objective),
      status: String(r.status),
      observation: r.observation ? String(r.observation) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));
  }

  async createToolCall(input: {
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
  }): Promise<ToolCallRecord> {
    const id = uid('tlc');
    const createdAt = nowIso();
    this.db
      .prepare(
        `INSERT INTO tool_calls (id, tenant_id, task_id, step_id, tool_name, input_json, output_json, status, idempotency_key, duration_ms, error_message, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.tenantId,
        input.taskId,
        input.stepId ?? null,
        input.toolName,
        JSON.stringify(input.inputJson),
        input.outputJson ? JSON.stringify(input.outputJson) : null,
        input.status,
        input.idempotencyKey ?? null,
        input.durationMs ?? null,
        input.errorMessage ?? null,
        createdAt,
      );
    return {
      id,
      tenantId: input.tenantId,
      taskId: input.taskId,
      stepId: input.stepId ?? null,
      toolName: input.toolName,
      inputJson: input.inputJson,
      outputJson: input.outputJson ?? null,
      status: input.status,
      idempotencyKey: input.idempotencyKey ?? null,
      durationMs: input.durationMs ?? null,
      errorMessage: input.errorMessage ?? null,
      createdAt,
    };
  }

  async updateToolCall(
    tenantId: string,
    toolCallId: string,
    patch: Partial<{
      outputJson: Record<string, unknown> | null;
      status: ToolCallRecord['status'];
      durationMs: number | null;
      errorMessage: string | null;
    }>,
  ): Promise<ToolCallRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM tool_calls WHERE tenant_id = ? AND id = ?')
      .get(tenantId, toolCallId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const current = this.mapToolCall(row);
    this.db
      .prepare(
        'UPDATE tool_calls SET output_json = ?, status = ?, duration_ms = ?, error_message = ? WHERE tenant_id = ? AND id = ?',
      )
      .run(
        patch.outputJson !== undefined
          ? patch.outputJson
            ? JSON.stringify(patch.outputJson)
            : null
          : current.outputJson
            ? JSON.stringify(current.outputJson)
            : null,
        patch.status ?? current.status,
        patch.durationMs !== undefined ? patch.durationMs : current.durationMs,
        patch.errorMessage !== undefined ? patch.errorMessage : current.errorMessage,
        tenantId,
        toolCallId,
      );
    const updated = this.db
      .prepare('SELECT * FROM tool_calls WHERE tenant_id = ? AND id = ?')
      .get(tenantId, toolCallId) as Record<string, unknown>;
    return this.mapToolCall(updated);
  }

  async listToolCalls(tenantId: string, taskId: string): Promise<ToolCallRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM tool_calls WHERE tenant_id = ? AND task_id = ? ORDER BY created_at ASC')
      .all(tenantId, taskId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapToolCall(r));
  }

  async findToolCallByIdempotencyKey(
    tenantId: string,
    taskId: string,
    idempotencyKey: string,
  ): Promise<ToolCallRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM tool_calls WHERE tenant_id = ? AND task_id = ? AND idempotency_key = ? LIMIT 1')
      .get(tenantId, taskId, idempotencyKey) as Record<string, unknown> | undefined;
    return row ? this.mapToolCall(row) : null;
  }

  private mapToolCall(r: Record<string, unknown>): ToolCallRecord {
    return {
      id: String(r.id),
      tenantId: String(r.tenant_id),
      taskId: String(r.task_id),
      stepId: r.step_id ? String(r.step_id) : null,
      toolName: String(r.tool_name),
      inputJson: JSON.parse(String(r.input_json)),
      outputJson: r.output_json ? JSON.parse(String(r.output_json)) : null,
      status: String(r.status) as ToolCallRecord['status'],
      idempotencyKey: r.idempotency_key ? String(r.idempotency_key) : null,
      durationMs: r.duration_ms === null ? null : Number(r.duration_ms),
      errorMessage: r.error_message ? String(r.error_message) : null,
      createdAt: String(r.created_at),
    };
  }

  async createApprovalRequest(input: {
    tenantId: string;
    taskId: string;
    stepId?: string | null;
    actionType: string;
    riskLevel: ApprovalRequestRecord['riskLevel'];
    summary: string;
    payloadJson: Record<string, unknown>;
  }): Promise<ApprovalRequestRecord> {
    const id = uid('apr');
    const createdAt = nowIso();
    this.db
      .prepare(
        `INSERT INTO approval_requests (id, tenant_id, task_id, step_id, action_type, risk_level, summary, payload_json, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      )
      .run(
        id,
        input.tenantId,
        input.taskId,
        input.stepId ?? null,
        input.actionType,
        input.riskLevel,
        input.summary,
        JSON.stringify(input.payloadJson),
        createdAt,
      );
    return {
      id,
      tenantId: input.tenantId,
      taskId: input.taskId,
      stepId: input.stepId ?? null,
      actionType: input.actionType,
      riskLevel: input.riskLevel,
      summary: input.summary,
      payloadJson: input.payloadJson,
      status: 'pending',
      decidedBy: null,
      decisionNote: null,
      decidedAt: null,
      createdAt,
    };
  }

  async listApprovalRequests(tenantId: string, taskId: string): Promise<ApprovalRequestRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM approval_requests WHERE tenant_id = ? AND task_id = ? ORDER BY created_at ASC')
      .all(tenantId, taskId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapApproval(r));
  }

  async decideApprovalRequest(
    tenantId: string,
    approvalId: string,
    decision: { status: 'approved' | 'rejected'; decidedBy: string; note?: string },
  ): Promise<ApprovalRequestRecord | null> {
    const decidedAt = nowIso();
    const res = this.db
      .prepare(
        `UPDATE approval_requests
         SET status = ?, decided_by = ?, decision_note = ?, decided_at = ?
         WHERE tenant_id = ? AND id = ? AND status = 'pending'`,
      )
      .run(decision.status, decision.decidedBy, decision.note ?? null, decidedAt, tenantId, approvalId);
    if (res.changes === 0) return null;
    const row = this.db
      .prepare('SELECT * FROM approval_requests WHERE tenant_id = ? AND id = ?')
      .get(tenantId, approvalId) as Record<string, unknown> | undefined;
    return row ? this.mapApproval(row) : null;
  }

  private mapApproval(r: Record<string, unknown>): ApprovalRequestRecord {
    return {
      id: String(r.id),
      tenantId: String(r.tenant_id),
      taskId: String(r.task_id),
      stepId: r.step_id ? String(r.step_id) : null,
      actionType: String(r.action_type),
      riskLevel: String(r.risk_level) as ApprovalRequestRecord['riskLevel'],
      summary: String(r.summary),
      payloadJson: JSON.parse(String(r.payload_json)),
      status: String(r.status) as ApprovalRequestRecord['status'],
      decidedBy: r.decided_by ? String(r.decided_by) : null,
      decisionNote: r.decision_note ? String(r.decision_note) : null,
      decidedAt: r.decided_at ? String(r.decided_at) : null,
      createdAt: String(r.created_at),
    };
  }

  async createCheckpoint(input: {
    tenantId: string;
    projectId: string;
    taskId?: string | null;
    label: string;
  }): Promise<CheckpointRecord> {
    const id = uid('chk');
    const createdAt = nowIso();
    this.db
      .prepare('INSERT INTO checkpoints (id, tenant_id, project_id, task_id, label, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, input.tenantId, input.projectId, input.taskId ?? null, input.label, createdAt);
    return { id, tenantId: input.tenantId, projectId: input.projectId, taskId: input.taskId ?? null, label: input.label, createdAt };
  }

  async listCheckpoints(tenantId: string, projectId: string): Promise<CheckpointRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM checkpoints WHERE tenant_id = ? AND project_id = ? ORDER BY created_at DESC')
      .all(tenantId, projectId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      tenantId: String(r.tenant_id),
      projectId: String(r.project_id),
      taskId: r.task_id ? String(r.task_id) : null,
      label: String(r.label),
      createdAt: String(r.created_at),
    }));
  }

  async getCheckpoint(tenantId: string, checkpointId: string): Promise<CheckpointRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM checkpoints WHERE tenant_id = ? AND id = ?')
      .get(tenantId, checkpointId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      tenantId: String(row.tenant_id),
      projectId: String(row.project_id),
      taskId: row.task_id ? String(row.task_id) : null,
      label: String(row.label),
      createdAt: String(row.created_at),
    };
  }

  async recordFileChange(input: Omit<FileChangeRecord, 'id' | 'createdAt'>): Promise<FileChangeRecord> {
    const id = uid('fch');
    const createdAt = nowIso();
    this.db
      .prepare(
        `INSERT INTO file_changes (id, tenant_id, checkpoint_id, task_id, project_id, relative_path, operation, before_content, after_content, before_hash, after_hash, unified_diff, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.tenantId,
        input.checkpointId,
        input.taskId,
        input.projectId,
        input.relativePath,
        input.operation,
        input.beforeContent,
        input.afterContent,
        input.beforeHash,
        input.afterHash,
        input.unifiedDiff,
        createdAt,
      );
    return { ...input, id, createdAt };
  }

  async listFileChangesForCheckpoint(tenantId: string, checkpointId: string): Promise<FileChangeRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM file_changes WHERE tenant_id = ? AND checkpoint_id = ? ORDER BY created_at ASC')
      .all(tenantId, checkpointId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapFileChange(r));
  }

  async listFileChangesForTask(tenantId: string, taskId: string): Promise<FileChangeRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM file_changes WHERE tenant_id = ? AND task_id = ? ORDER BY created_at ASC')
      .all(tenantId, taskId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapFileChange(r));
  }

  private mapFileChange(r: Record<string, unknown>): FileChangeRecord {
    return {
      id: String(r.id),
      tenantId: String(r.tenant_id),
      checkpointId: r.checkpoint_id ? String(r.checkpoint_id) : null,
      taskId: r.task_id ? String(r.task_id) : null,
      projectId: String(r.project_id),
      relativePath: String(r.relative_path),
      operation: String(r.operation) as FileChangeRecord['operation'],
      beforeContent: r.before_content !== null ? String(r.before_content) : null,
      afterContent: r.after_content !== null ? String(r.after_content) : null,
      beforeHash: r.before_hash ? String(r.before_hash) : null,
      afterHash: r.after_hash ? String(r.after_hash) : null,
      unifiedDiff: String(r.unified_diff),
      createdAt: String(r.created_at),
    };
  }

  // ==================== Skills & Instructions ====================

  async upsertSkill(input: Omit<SkillRecord, 'id' | 'createdAt'>): Promise<SkillRecord> {
    const id = uid('skl');
    const createdAt = nowIso();
    this.db
      .prepare(
        `INSERT INTO skills (id, tenant_id, name, version, description, instructions, permissions_json, enabled, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(tenant_id, name) DO UPDATE SET
           version = excluded.version,
           description = excluded.description,
           instructions = excluded.instructions,
           permissions_json = excluded.permissions_json,
           enabled = excluded.enabled`,
      )
      .run(
        id,
        input.tenantId,
        input.name,
        input.version,
        input.description,
        input.instructions,
        JSON.stringify(input.permissions),
        input.enabled ? 1 : 0,
        createdAt,
      );
    const row = this.db
      .prepare('SELECT * FROM skills WHERE tenant_id = ? AND name = ?')
      .get(input.tenantId, input.name) as Record<string, unknown>;
    return {
      id: String(row.id),
      tenantId: String(row.tenant_id),
      name: String(row.name),
      version: String(row.version),
      description: String(row.description),
      instructions: String(row.instructions),
      permissions: JSON.parse(String(row.permissions_json)),
      enabled: Boolean(row.enabled),
      createdAt: String(row.created_at),
    };
  }

  async listSkills(tenantId: string): Promise<SkillRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM skills WHERE tenant_id = ? ORDER BY name ASC')
      .all(tenantId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      tenantId: String(r.tenant_id),
      name: String(r.name),
      version: String(r.version),
      description: String(r.description),
      instructions: String(r.instructions),
      permissions: JSON.parse(String(r.permissions_json)),
      enabled: Boolean(r.enabled),
      createdAt: String(r.created_at),
    }));
  }

  async setSkillEnabled(tenantId: string, skillId: string, enabled: boolean): Promise<boolean> {
    const res = this.db
      .prepare('UPDATE skills SET enabled = ? WHERE tenant_id = ? AND id = ?')
      .run(enabled ? 1 : 0, tenantId, skillId);
    return res.changes > 0;
  }

  async upsertInstruction(input: Omit<AgentInstructionRecord, 'id' | 'updatedAt'>): Promise<AgentInstructionRecord> {
    const id = uid('ins');
    const updatedAt = nowIso();
    this.db
      .prepare(
        `INSERT INTO agent_instructions (id, tenant_id, scope, project_id, agent_role, content, enabled, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.tenantId,
        input.scope,
        input.projectId,
        input.agentRole,
        input.content,
        input.enabled ? 1 : 0,
        updatedAt,
      );
    return { ...input, id, updatedAt };
  }

  async listInstructions(tenantId: string, projectId?: string): Promise<AgentInstructionRecord[]> {
    const rows = projectId
      ? (this.db
          .prepare('SELECT * FROM agent_instructions WHERE tenant_id = ? AND (project_id IS NULL OR project_id = ?) ORDER BY updated_at DESC')
          .all(tenantId, projectId) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM agent_instructions WHERE tenant_id = ? ORDER BY updated_at DESC')
          .all(tenantId) as Array<Record<string, unknown>>);
    return rows.map((r) => ({
      id: String(r.id),
      tenantId: String(r.tenant_id),
      scope: String(r.scope) as AgentInstructionRecord['scope'],
      projectId: r.project_id ? String(r.project_id) : null,
      agentRole: r.agent_role ? String(r.agent_role) : null,
      content: String(r.content),
      enabled: Boolean(r.enabled),
      updatedAt: String(r.updated_at),
    }));
  }

  // ==================== Knowledge, Datasets, Crawler, GGUF, Audit ====================

  async createKnowledgeDocument(input: {
    tenantId: string;
    projectId?: string | null;
    title: string;
    sourceType: 'upload' | 'crawl' | 'project';
    sourceUri: string;
    sha256: string;
    chunks: Array<{ chunkIndex: number; content: string; embedding?: number[] | null; metadata?: Record<string, unknown> | null }>;
  }): Promise<KnowledgeDocumentRecord> {
    return await this.transaction(() => {
      const id = uid('kdc');
      const createdAt = nowIso();
      this.db
        .prepare(
          `INSERT INTO knowledge_documents (id, tenant_id, project_id, title, source_type, source_uri, sha256, chunk_count, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.tenantId,
          input.projectId ?? null,
          input.title,
          input.sourceType,
          input.sourceUri,
          input.sha256,
          input.chunks.length,
          createdAt,
        );

      const chunkStmt = this.db.prepare(
        `INSERT INTO knowledge_chunks (id, tenant_id, document_id, chunk_index, content, embedding_json, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const chunk of input.chunks) {
        chunkStmt.run(
          uid('kch'),
          input.tenantId,
          id,
          chunk.chunkIndex,
          chunk.content,
          chunk.embedding ? JSON.stringify(chunk.embedding) : null,
          chunk.metadata ? JSON.stringify(chunk.metadata) : null,
        );
      }

      return {
        id,
        tenantId: input.tenantId,
        projectId: input.projectId ?? null,
        title: input.title,
        sourceType: input.sourceType,
        sourceUri: input.sourceUri,
        sha256: input.sha256,
        chunkCount: input.chunks.length,
        createdAt,
      };
    });
  }

  async listKnowledgeDocuments(tenantId: string, projectId?: string): Promise<KnowledgeDocumentRecord[]> {
    const rows = projectId
      ? (this.db
          .prepare('SELECT * FROM knowledge_documents WHERE tenant_id = ? AND project_id = ? ORDER BY created_at DESC')
          .all(tenantId, projectId) as Array<Record<string, unknown>>)
      : (this.db
          .prepare('SELECT * FROM knowledge_documents WHERE tenant_id = ? ORDER BY created_at DESC')
          .all(tenantId) as Array<Record<string, unknown>>);
    return rows.map((r) => ({
      id: String(r.id),
      tenantId: String(r.tenant_id),
      projectId: r.project_id ? String(r.project_id) : null,
      title: String(r.title),
      sourceType: String(r.source_type) as KnowledgeDocumentRecord['sourceType'],
      sourceUri: String(r.source_uri),
      sha256: String(r.sha256),
      chunkCount: Number(r.chunk_count),
      createdAt: String(r.created_at),
    }));
  }

  async deleteKnowledgeDocument(tenantId: string, documentId: string): Promise<boolean> {
    const res = this.db
      .prepare('DELETE FROM knowledge_documents WHERE tenant_id = ? AND id = ?')
      .run(tenantId, documentId);
    return res.changes > 0;
  }

  async searchKnowledgeChunks(
    tenantId: string,
    query: string,
    options: { projectId?: string; queryEmbedding?: number[]; limit?: number } = {},
  ): Promise<Array<KnowledgeChunkRecord & { documentTitle: string; sourceUri: string; score: number }>> {
    const limit = options.limit ?? 8;
    const rows = options.projectId
      ? (this.db
          .prepare(
            `SELECT c.*, d.title AS doc_title, d.source_uri
             FROM knowledge_chunks c
             JOIN knowledge_documents d ON d.id = c.document_id
             WHERE c.tenant_id = ? AND (d.project_id IS NULL OR d.project_id = ?)`,
          )
          .all(tenantId, options.projectId) as Array<Record<string, unknown>>)
      : (this.db
          .prepare(
            `SELECT c.*, d.title AS doc_title, d.source_uri
             FROM knowledge_chunks c
             JOIN knowledge_documents d ON d.id = c.document_id
             WHERE c.tenant_id = ?`,
          )
          .all(tenantId) as Array<Record<string, unknown>>);

    const terms = query
      .toLowerCase()
      .split(/[^a-z0-9_]+/)
      .filter((t) => t.length >= 2);

    const scored = rows.map((r) => {
      const content = String(r.content);
      const lower = content.toLowerCase();
      let keywordHits = 0;
      for (const term of terms) {
        if (lower.includes(term)) keywordHits += 1;
      }
      const keywordScore = terms.length > 0 ? keywordHits / terms.length : 0;
      const embedding = r.embedding_json ? (JSON.parse(String(r.embedding_json)) as number[]) : null;
      const vectorScore =
        options.queryEmbedding && embedding ? Math.max(0, cosineSimilarity(options.queryEmbedding, embedding)) : 0;
      const score = options.queryEmbedding && embedding ? keywordScore * 0.5 + vectorScore * 0.5 : keywordScore;

      return {
        id: String(r.id),
        tenantId: String(r.tenant_id),
        documentId: String(r.document_id),
        chunkIndex: Number(r.chunk_index),
        content,
        embedding,
        metadata: r.metadata_json ? JSON.parse(String(r.metadata_json)) : null,
        documentTitle: String(r.doc_title),
        sourceUri: String(r.source_uri),
        score,
      };
    });

    return scored
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  async createDataset(input: Omit<DatasetRecord, 'id' | 'createdAt'>): Promise<DatasetRecord> {
    const id = uid('dst');
    const createdAt = nowIso();
    this.db
      .prepare(
        `INSERT INTO datasets (id, tenant_id, project_id, name, version, record_count, duplicate_count, sensitive_findings_count, records_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.tenantId,
        input.projectId,
        input.name,
        input.version,
        input.recordCount,
        input.duplicateCount,
        input.sensitiveFindingsCount,
        JSON.stringify(input.records),
        createdAt,
      );
    return { ...input, id, createdAt };
  }

  async listDatasets(tenantId: string): Promise<DatasetRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM datasets WHERE tenant_id = ? ORDER BY created_at DESC')
      .all(tenantId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      tenantId: String(r.tenant_id),
      projectId: r.project_id ? String(r.project_id) : null,
      name: String(r.name),
      version: Number(r.version),
      recordCount: Number(r.record_count),
      duplicateCount: Number(r.duplicate_count),
      sensitiveFindingsCount: Number(r.sensitive_findings_count),
      records: JSON.parse(String(r.records_json)),
      createdAt: String(r.created_at),
    }));
  }

  async deleteDataset(tenantId: string, datasetId: string): Promise<boolean> {
    const res = this.db.prepare('DELETE FROM datasets WHERE tenant_id = ? AND id = ?').run(tenantId, datasetId);
    return res.changes > 0;
  }

  async createCrawlJob(input: {
    tenantId: string;
    projectId?: string | null;
    seedUrl: string;
    allowedDomains: string[];
    maxDepth: number;
    maxPages: number;
  }): Promise<CrawlJobRecord> {
    const id = uid('crw');
    const createdAt = nowIso();
    this.db
      .prepare(
        `INSERT INTO crawl_jobs (id, tenant_id, project_id, seed_url, allowed_domains_json, max_depth, max_pages, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?)`,
      )
      .run(
        id,
        input.tenantId,
        input.projectId ?? null,
        input.seedUrl,
        JSON.stringify(input.allowedDomains),
        input.maxDepth,
        input.maxPages,
        createdAt,
      );
    return {
      id,
      tenantId: input.tenantId,
      projectId: input.projectId ?? null,
      seedUrl: input.seedUrl,
      allowedDomains: input.allowedDomains,
      maxDepth: input.maxDepth,
      maxPages: input.maxPages,
      status: 'queued',
      pagesCrawled: 0,
      results: [],
      errors: [],
      requestsIssued: 0,
      errorMessage: null,
      createdAt,
      completedAt: null,
    };
  }

  async updateCrawlJob(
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
  ): Promise<CrawlJobRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM crawl_jobs WHERE tenant_id = ? AND id = ?')
      .get(tenantId, jobId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const current = this.mapCrawlJob(row);
    this.db
      .prepare(
        `UPDATE crawl_jobs SET status = ?, pages_crawled = ?, results_json = ?, errors_json = ?, requests_issued = ?, error_message = ?, completed_at = ?
         WHERE tenant_id = ? AND id = ?`,
      )
      .run(
        patch.status ?? current.status,
        patch.pagesCrawled ?? current.pagesCrawled,
        patch.results ? JSON.stringify(patch.results) : JSON.stringify(current.results),
        patch.errors ? JSON.stringify(patch.errors) : JSON.stringify(current.errors),
        patch.requestsIssued ?? current.requestsIssued,
        patch.errorMessage !== undefined ? patch.errorMessage : current.errorMessage,
        patch.completedAt !== undefined ? patch.completedAt : current.completedAt,
        tenantId,
        jobId,
      );
    const updated = this.db
      .prepare('SELECT * FROM crawl_jobs WHERE tenant_id = ? AND id = ?')
      .get(tenantId, jobId) as Record<string, unknown>;
    return this.mapCrawlJob(updated);
  }

  async listCrawlJobs(tenantId: string): Promise<CrawlJobRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM crawl_jobs WHERE tenant_id = ? ORDER BY created_at DESC')
      .all(tenantId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapCrawlJob(r));
  }

  private mapCrawlJob(r: Record<string, unknown>): CrawlJobRecord {
    return {
      id: String(r.id),
      tenantId: String(r.tenant_id),
      projectId: r.project_id ? String(r.project_id) : null,
      seedUrl: String(r.seed_url),
      allowedDomains: JSON.parse(String(r.allowed_domains_json)),
      maxDepth: Number(r.max_depth),
      maxPages: Number(r.max_pages),
      status: String(r.status) as CrawlJobRecord['status'],
      pagesCrawled: Number(r.pages_crawled),
      results: JSON.parse(String(r.results_json)),
      errors: r.errors_json ? JSON.parse(String(r.errors_json)) : [],
      requestsIssued: r.requests_issued ? Number(r.requests_issued) : 0,
      errorMessage: r.error_message ? String(r.error_message) : null,
      createdAt: String(r.created_at),
      completedAt: r.completed_at ? String(r.completed_at) : null,
    };
  }

  async createGgufModel(input: Omit<GgufModelRecord, 'id' | 'createdAt'>): Promise<GgufModelRecord> {
    const id = uid('ggf');
    const createdAt = nowIso();
    this.db
      .prepare(
        `INSERT INTO gguf_models (id, tenant_id, filename, file_path, sha256, size_bytes, architecture, quantization, tensor_count, metadata_json, status, compatibility_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.tenantId,
        input.filename,
        input.filePath,
        input.sha256,
        input.sizeBytes,
        input.architecture,
        input.quantization,
        input.tensorCount,
        input.metadata ? JSON.stringify(input.metadata) : null,
        input.status,
        input.compatibility ? JSON.stringify(input.compatibility) : null,
        createdAt,
      );
    return { ...input, id, createdAt };
  }

  async listGgufModels(tenantId: string): Promise<GgufModelRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM gguf_models WHERE tenant_id = ? ORDER BY created_at DESC')
      .all(tenantId) as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapGguf(r));
  }

  async getGgufModel(tenantId: string, modelRecordId: string): Promise<GgufModelRecord | null> {
    const row = this.db
      .prepare('SELECT * FROM gguf_models WHERE tenant_id = ? AND id = ?')
      .get(tenantId, modelRecordId) as Record<string, unknown> | undefined;
    return row ? this.mapGguf(row) : null;
  }

  private mapGguf(r: Record<string, unknown>): GgufModelRecord {
    return {
      id: String(r.id),
      tenantId: String(r.tenant_id),
      filename: String(r.filename),
      filePath: String(r.file_path),
      sha256: String(r.sha256),
      sizeBytes: Number(r.size_bytes),
      architecture: r.architecture ? String(r.architecture) : null,
      quantization: r.quantization ? String(r.quantization) : null,
      tensorCount: r.tensor_count === null ? null : Number(r.tensor_count),
      metadata: r.metadata_json ? JSON.parse(String(r.metadata_json)) : null,
      status: String(r.status) as GgufModelRecord['status'],
      compatibility: r.compatibility_json ? JSON.parse(String(r.compatibility_json)) : null,
      createdAt: String(r.created_at),
    };
  }

  async appendAuditLog(input: {
    tenantId: string;
    userId?: string | null;
    action: string;
    resourceType: string;
    resourceId?: string | null;
    details?: Record<string, unknown> | null;
  }): Promise<AuditLogRecord> {
    const id = uid('aud');
    const createdAt = nowIso();
    this.db
      .prepare(
        `INSERT INTO audit_logs (id, tenant_id, user_id, action, resource_type, resource_id, details_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.tenantId,
        input.userId ?? null,
        input.action,
        input.resourceType,
        input.resourceId ?? null,
        input.details ? JSON.stringify(input.details) : null,
        createdAt,
      );
    return {
      id,
      tenantId: input.tenantId,
      userId: input.userId ?? null,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      details: input.details ?? null,
      createdAt,
    };
  }

  async listAuditLogs(tenantId: string, limit = 100): Promise<AuditLogRecord[]> {
    const rows = this.db
      .prepare('SELECT * FROM audit_logs WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?')
      .all(tenantId, limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      tenantId: String(r.tenant_id),
      userId: r.user_id ? String(r.user_id) : null,
      action: String(r.action),
      resourceType: String(r.resource_type),
      resourceId: r.resource_id ? String(r.resource_id) : null,
      details: r.details_json ? JSON.parse(String(r.details_json)) : null,
      createdAt: String(r.created_at),
    }));
  }
}
