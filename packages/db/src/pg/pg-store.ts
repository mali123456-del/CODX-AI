import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { ConflictError, type ApiScope, type ModelCapabilities, type ProviderId, type StructuredPlan } from '@codx/shared';
import * as schema from './schema.js';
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
} from '../types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function uid(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

function iso(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  return String(v);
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

export function createPgDrizzle(connectionString: string) {
  const pool = new pg.Pool({ connectionString });
  return { pool, db: drizzle(pool, { schema }) };
}

export class PgCodxStore implements CodxStore {
  public readonly dialect = 'postgres' as const;
  private pool: pg.Pool;

  constructor(connectionString: string) {
    this.pool = new pg.Pool({ connectionString });
  }

  async migrate(): Promise<void> {
    const sqlPath = path.resolve(__dirname, '../../migrations/0001_initial_pg.sql');
    const sql = await fs.readFile(sqlPath, 'utf8');
    await this.pool.query(sql);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  async transaction<T>(fn: () => Promise<T> | T): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const res = await fn();
      await client.query('COMMIT');
      return res;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async createUserWithTenant(input: {
    email: string;
    name: string;
    passwordHash: string;
    tenantName: string;
    tenantSlug: string;
  }): Promise<{ user: UserRecord; tenant: TenantRecord; membership: MembershipRecord }> {
    const emailNorm = input.email.trim().toLowerCase();
    const existing = await this.getUserByEmail(emailNorm);
    if (existing) throw new ConflictError('An account with this email already exists');

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const createdAt = new Date().toISOString();
      const userId = uid('usr');
      const tenantId = uid('tnt');
      const membershipId = uid('mbr');

      await client.query(
        'INSERT INTO users (id, email, name, password_hash, created_at) VALUES ($1, $2, $3, $4, $5)',
        [userId, emailNorm, input.name.trim(), input.passwordHash, createdAt],
      );
      await client.query('INSERT INTO tenants (id, name, slug, created_at) VALUES ($1, $2, $3, $4)', [
        tenantId,
        input.tenantName.trim(),
        input.tenantSlug,
        createdAt,
      ]);
      await client.query(
        'INSERT INTO memberships (id, tenant_id, user_id, role, created_at) VALUES ($1, $2, $3, $4, $5)',
        [membershipId, tenantId, userId, 'owner', createdAt],
      );
      await client.query('COMMIT');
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
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getUserByEmail(email: string): Promise<UserRecord | null> {
    const { rows } = await this.pool.query('SELECT * FROM users WHERE email = $1', [email.trim().toLowerCase()]);
    const r = rows[0];
    return r
      ? { id: r.id, email: r.email, name: r.name, passwordHash: r.password_hash, createdAt: iso(r.created_at) }
      : null;
  }

  async getUserById(userId: string): Promise<UserRecord | null> {
    const { rows } = await this.pool.query('SELECT * FROM users WHERE id = $1', [userId]);
    const r = rows[0];
    return r
      ? { id: r.id, email: r.email, name: r.name, passwordHash: r.password_hash, createdAt: iso(r.created_at) }
      : null;
  }

  async getTenantById(tenantId: string): Promise<TenantRecord | null> {
    const { rows } = await this.pool.query('SELECT * FROM tenants WHERE id = $1', [tenantId]);
    const r = rows[0];
    return r
      ? {
          id: r.id,
          name: r.name,
          slug: r.slug,
          dailyBudgetUsd: r.daily_budget_usd,
          monthlyBudgetUsd: r.monthly_budget_usd,
          createdAt: iso(r.created_at),
        }
      : null;
  }

  async updateTenantBudgets(
    tenantId: string,
    budgets: { dailyBudgetUsd?: number | null; monthlyBudgetUsd?: number | null },
  ): Promise<TenantRecord> {
    const current = await this.getTenantById(tenantId);
    if (!current) throw new Error('Tenant not found');
    const daily = budgets.dailyBudgetUsd !== undefined ? budgets.dailyBudgetUsd : current.dailyBudgetUsd;
    const monthly = budgets.monthlyBudgetUsd !== undefined ? budgets.monthlyBudgetUsd : current.monthlyBudgetUsd;
    await this.pool.query('UPDATE tenants SET daily_budget_usd = $1, monthly_budget_usd = $2 WHERE id = $3', [
      daily,
      monthly,
      tenantId,
    ]);
    return { ...current, dailyBudgetUsd: daily, monthlyBudgetUsd: monthly };
  }

  async listMembershipsForUser(userId: string): Promise<Array<MembershipRecord & { tenant: TenantRecord }>> {
    const { rows } = await this.pool.query(
      `SELECT m.*, t.name AS t_name, t.slug AS t_slug, t.daily_budget_usd, t.monthly_budget_usd, t.created_at AS t_created_at
       FROM memberships m JOIN tenants t ON t.id = m.tenant_id WHERE m.user_id = $1`,
      [userId],
    );
    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      userId: r.user_id,
      role: r.role,
      createdAt: iso(r.created_at),
      tenant: {
        id: r.tenant_id,
        name: r.t_name,
        slug: r.t_slug,
        dailyBudgetUsd: r.daily_budget_usd,
        monthlyBudgetUsd: r.monthly_budget_usd,
        createdAt: iso(r.t_created_at),
      },
    }));
  }

  async getMembership(tenantId: string, userId: string): Promise<MembershipRecord | null> {
    const { rows } = await this.pool.query('SELECT * FROM memberships WHERE tenant_id = $1 AND user_id = $2', [
      tenantId,
      userId,
    ]);
    const r = rows[0];
    return r
      ? { id: r.id, tenantId: r.tenant_id, userId: r.user_id, role: r.role, createdAt: iso(r.created_at) }
      : null;
  }

  async createSession(input: {
    userId: string;
    tenantId: string;
    tokenHash: string;
    expiresAt: string;
  }): Promise<SessionRecord> {
    const id = uid('ses');
    const createdAt = new Date().toISOString();
    await this.pool.query(
      'INSERT INTO sessions (id, user_id, tenant_id, token_hash, expires_at, created_at) VALUES ($1, $2, $3, $4, $5, $6)',
      [id, input.userId, input.tenantId, input.tokenHash, input.expiresAt, createdAt],
    );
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
    const { rows } = await this.pool.query(
      'SELECT * FROM sessions WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW()',
      [tokenHash],
    );
    const r = rows[0];
    return r
      ? {
          id: r.id,
          userId: r.user_id,
          tenantId: r.tenant_id,
          tokenHash: r.token_hash,
          expiresAt: iso(r.expires_at),
          revokedAt: r.revoked_at ? iso(r.revoked_at) : null,
          createdAt: iso(r.created_at),
        }
      : null;
  }

  async revokeSessionByTokenHash(tokenHash: string): Promise<void> {
    await this.pool.query('UPDATE sessions SET revoked_at = NOW() WHERE token_hash = $1', [tokenHash]);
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
    const createdAt = new Date().toISOString();
    await this.pool.query(
      `INSERT INTO api_tokens (id, tenant_id, user_id, name, prefix_label, token_hash, scopes, expires_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)`,
      [
        id,
        input.tenantId,
        input.userId,
        input.name,
        input.prefixLabel,
        input.tokenHash,
        JSON.stringify(input.scopes),
        input.expiresAt ?? null,
        createdAt,
      ],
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
    const { rows } = await this.pool.query(
      'SELECT * FROM api_tokens WHERE tenant_id = $1 ORDER BY created_at DESC',
      [tenantId],
    );
    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      userId: r.user_id,
      name: r.name,
      prefixLabel: r.prefix_label,
      tokenHash: r.token_hash,
      scopes: r.scopes,
      expiresAt: r.expires_at ? iso(r.expires_at) : null,
      revokedAt: r.revoked_at ? iso(r.revoked_at) : null,
      lastUsedAt: r.last_used_at ? iso(r.last_used_at) : null,
      createdAt: iso(r.created_at),
    }));
  }

  async getActiveApiTokenByHash(tokenHash: string): Promise<ApiTokenRecord | null> {
    const { rows } = await this.pool.query(
      'SELECT * FROM api_tokens WHERE token_hash = $1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())',
      [tokenHash],
    );
    const r = rows[0];
    if (!r) return null;
    await this.pool.query('UPDATE api_tokens SET last_used_at = NOW() WHERE id = $1', [r.id]);
    return {
      id: r.id,
      tenantId: r.tenant_id,
      userId: r.user_id,
      name: r.name,
      prefixLabel: r.prefix_label,
      tokenHash: r.token_hash,
      scopes: r.scopes,
      expiresAt: r.expires_at ? iso(r.expires_at) : null,
      revokedAt: null,
      lastUsedAt: new Date().toISOString(),
      createdAt: iso(r.created_at),
    };
  }

  async revokeApiToken(tenantId: string, tokenId: string): Promise<boolean> {
    const res = await this.pool.query(
      'UPDATE api_tokens SET revoked_at = NOW() WHERE tenant_id = $1 AND id = $2 AND revoked_at IS NULL',
      [tenantId, tokenId],
    );
    return (res.rowCount ?? 0) > 0;
  }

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
    const { rows } = await this.pool.query(
      `INSERT INTO projects (id, tenant_id, name, description, connection_type, root_path, github_repo, github_branch, instructions)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [
        id,
        input.tenantId,
        input.name,
        input.description ?? '',
        input.connectionType,
        input.rootPath ?? null,
        input.githubRepo ?? null,
        input.githubBranch ?? null,
        input.instructions ?? '',
      ],
    );
    return this.mapProject(rows[0]);
  }

  async listProjects(tenantId: string, includeArchived = false): Promise<ProjectRecord[]> {
    const sql = includeArchived
      ? 'SELECT * FROM projects WHERE tenant_id = $1 ORDER BY updated_at DESC'
      : 'SELECT * FROM projects WHERE tenant_id = $1 AND archived = FALSE ORDER BY updated_at DESC';
    const { rows } = await this.pool.query(sql, [tenantId]);
    return rows.map((r) => this.mapProject(r));
  }

  async getProject(tenantId: string, projectId: string): Promise<ProjectRecord | null> {
    const { rows } = await this.pool.query('SELECT * FROM projects WHERE tenant_id = $1 AND id = $2', [
      tenantId,
      projectId,
    ]);
    return rows[0] ? this.mapProject(rows[0]) : null;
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
    const { rows } = await this.pool.query(
      `UPDATE projects SET name = $1, description = $2, instructions = $3, preferred_provider = $4,
        preferred_model = $5, index_status = $6, archived = $7, github_repo = $8, github_branch = $9, updated_at = NOW()
       WHERE tenant_id = $10 AND id = $11 RETURNING *`,
      [
        patch.name ?? existing.name,
        patch.description ?? existing.description,
        patch.instructions ?? existing.instructions,
        patch.preferredProvider !== undefined ? patch.preferredProvider : existing.preferredProvider,
        patch.preferredModel !== undefined ? patch.preferredModel : existing.preferredModel,
        patch.indexStatus ?? existing.indexStatus,
        patch.archived ?? existing.archived,
        patch.githubRepo !== undefined ? patch.githubRepo : existing.githubRepo,
        patch.githubBranch !== undefined ? patch.githubBranch : existing.githubBranch,
        tenantId,
        projectId,
      ],
    );
    return rows[0] ? this.mapProject(rows[0]) : null;
  }

  async deleteProject(tenantId: string, projectId: string): Promise<boolean> {
    const res = await this.pool.query('DELETE FROM projects WHERE tenant_id = $1 AND id = $2', [tenantId, projectId]);
    return (res.rowCount ?? 0) > 0;
  }

  private mapProject(r: Record<string, any>): ProjectRecord {
    return {
      id: r.id,
      tenantId: r.tenant_id,
      name: r.name,
      description: r.description,
      connectionType: r.connection_type,
      rootPath: r.root_path,
      githubRepo: r.github_repo,
      githubBranch: r.github_branch,
      instructions: r.instructions,
      preferredProvider: r.preferred_provider,
      preferredModel: r.preferred_model,
      indexStatus: r.index_status,
      archived: Boolean(r.archived),
      createdAt: iso(r.created_at),
      updatedAt: iso(r.updated_at),
    };
  }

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
    const { rows } = await this.pool.query(
      `INSERT INTO conversations (id, tenant_id, user_id, project_id, title, mode, provider, model_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [
        id,
        input.tenantId,
        input.userId,
        input.projectId ?? null,
        input.title,
        input.mode ?? 'ask',
        input.provider ?? null,
        input.modelId ?? null,
      ],
    );
    return this.mapConversation(rows[0]);
  }

  async listConversations(tenantId: string, search?: string): Promise<ConversationRecord[]> {
    const { rows } = search
      ? await this.pool.query(
          'SELECT * FROM conversations WHERE tenant_id = $1 AND title ILIKE $2 ORDER BY updated_at DESC',
          [tenantId, `%${search}%`],
        )
      : await this.pool.query('SELECT * FROM conversations WHERE tenant_id = $1 ORDER BY updated_at DESC', [tenantId]);
    return rows.map((r) => this.mapConversation(r));
  }

  async getConversation(tenantId: string, conversationId: string): Promise<ConversationRecord | null> {
    const { rows } = await this.pool.query('SELECT * FROM conversations WHERE tenant_id = $1 AND id = $2', [
      tenantId,
      conversationId,
    ]);
    return rows[0] ? this.mapConversation(rows[0]) : null;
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
    const { rows } = await this.pool.query(
      `UPDATE conversations SET title = $1, mode = $2, provider = $3, model_id = $4, project_id = $5, updated_at = NOW()
       WHERE tenant_id = $6 AND id = $7 RETURNING *`,
      [
        patch.title ?? existing.title,
        patch.mode ?? existing.mode,
        patch.provider !== undefined ? patch.provider : existing.provider,
        patch.modelId !== undefined ? patch.modelId : existing.modelId,
        patch.projectId !== undefined ? patch.projectId : existing.projectId,
        tenantId,
        conversationId,
      ],
    );
    return rows[0] ? this.mapConversation(rows[0]) : null;
  }

  private mapConversation(r: Record<string, any>): ConversationRecord {
    return {
      id: r.id,
      tenantId: r.tenant_id,
      userId: r.user_id,
      projectId: r.project_id,
      title: r.title,
      mode: r.mode,
      provider: r.provider,
      modelId: r.model_id,
      createdAt: iso(r.created_at),
      updatedAt: iso(r.updated_at),
    };
  }

  async deleteConversation(tenantId: string, conversationId: string): Promise<boolean> {
    const result = await this.pool.query(
      'DELETE FROM conversations WHERE tenant_id = $1 AND id = $2',
      [tenantId, conversationId],
    );
    return (result.rowCount ?? 0) > 0;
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
    const { rows } = await this.pool.query(
      `INSERT INTO messages (id, tenant_id, conversation_id, role, content, provider, model_id, token_usage, citations)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb) RETURNING *`,
      [
        id,
        input.tenantId,
        input.conversationId,
        input.role,
        input.content,
        input.provider ?? null,
        input.modelId ?? null,
        input.tokenUsage ? JSON.stringify(input.tokenUsage) : null,
        input.citations ? JSON.stringify(input.citations) : null,
      ],
    );
    await this.pool.query('UPDATE conversations SET updated_at = NOW() WHERE tenant_id = $1 AND id = $2', [
      input.tenantId,
      input.conversationId,
    ]);
    const r = rows[0];
    return {
      id: r.id,
      tenantId: r.tenant_id,
      conversationId: r.conversation_id,
      role: r.role,
      content: r.content,
      provider: r.provider,
      modelId: r.model_id,
      tokenUsage: r.token_usage,
      citations: r.citations,
      createdAt: iso(r.created_at),
    };
  }

  async listMessages(tenantId: string, conversationId: string): Promise<MessageRecord[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM messages WHERE tenant_id = $1 AND conversation_id = $2 ORDER BY created_at ASC',
      [tenantId, conversationId],
    );
    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      conversationId: r.conversation_id,
      role: r.role,
      content: r.content,
      provider: r.provider,
      modelId: r.model_id,
      tokenUsage: r.token_usage,
      citations: r.citations,
      createdAt: iso(r.created_at),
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
    const { rows } = await this.pool.query(
      `INSERT INTO attachments (id, tenant_id, conversation_id, message_id, filename, mime_type, size_bytes, content_text, sha256)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [
        id,
        input.tenantId,
        input.conversationId,
        input.messageId ?? null,
        input.filename,
        input.mimeType,
        input.sizeBytes,
        input.contentText ?? null,
        input.sha256,
      ],
    );
    const r = rows[0];
    return {
      id: r.id,
      tenantId: r.tenant_id,
      conversationId: r.conversation_id,
      messageId: r.message_id,
      filename: r.filename,
      mimeType: r.mime_type,
      sizeBytes: r.size_bytes,
      contentText: r.content_text,
      sha256: r.sha256,
      createdAt: iso(r.created_at),
    };
  }

  async listAttachments(tenantId: string, conversationId: string): Promise<AttachmentRecord[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM attachments WHERE tenant_id = $1 AND conversation_id = $2 ORDER BY created_at ASC',
      [tenantId, conversationId],
    );
    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      conversationId: r.conversation_id,
      messageId: r.message_id,
      filename: r.filename,
      mimeType: r.mime_type,
      sizeBytes: r.size_bytes,
      contentText: r.content_text,
      sha256: r.sha256,
      createdAt: iso(r.created_at),
    }));
  }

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
    const id = uid('prv');
    const { rows } = await this.pool.query(
      `INSERT INTO provider_configs (id, tenant_id, provider, encrypted_api_key, masked_key, base_url, enabled, default_model_id, last_verified_at, last_error)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (tenant_id, provider) DO UPDATE SET
         encrypted_api_key = EXCLUDED.encrypted_api_key,
         masked_key = EXCLUDED.masked_key,
         base_url = COALESCE(EXCLUDED.base_url, provider_configs.base_url),
         enabled = EXCLUDED.enabled,
         default_model_id = COALESCE(EXCLUDED.default_model_id, provider_configs.default_model_id),
         last_verified_at = COALESCE(EXCLUDED.last_verified_at, provider_configs.last_verified_at),
         last_error = EXCLUDED.last_error,
         updated_at = NOW()
       RETURNING *`,
      [
        id,
        input.tenantId,
        input.provider,
        input.encryptedApiKey,
        input.maskedKey,
        input.baseUrl ?? null,
        input.enabled ?? true,
        input.defaultModelId ?? null,
        input.lastVerifiedAt ?? null,
        input.lastError ?? null,
      ],
    );
    return this.mapProviderConfig(rows[0]);
  }

  async getProviderConfig(tenantId: string, provider: ProviderId): Promise<ProviderConfigRecord | null> {
    const { rows } = await this.pool.query(
      'SELECT * FROM provider_configs WHERE tenant_id = $1 AND provider = $2',
      [tenantId, provider],
    );
    return rows[0] ? this.mapProviderConfig(rows[0]) : null;
  }

  async listProviderConfigs(tenantId: string): Promise<ProviderConfigRecord[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM provider_configs WHERE tenant_id = $1 ORDER BY provider ASC',
      [tenantId],
    );
    return rows.map((r) => this.mapProviderConfig(r));
  }

  async deleteProviderConfig(tenantId: string, provider: ProviderId): Promise<boolean> {
    const res = await this.pool.query('DELETE FROM provider_configs WHERE tenant_id = $1 AND provider = $2', [
      tenantId,
      provider,
    ]);
    await this.pool.query('DELETE FROM model_registry WHERE tenant_id = $1 AND provider = $2', [tenantId, provider]);
    return (res.rowCount ?? 0) > 0;
  }

  private mapProviderConfig(r: Record<string, any>): ProviderConfigRecord {
    return {
      id: r.id,
      tenantId: r.tenant_id,
      provider: r.provider,
      encryptedApiKey: r.encrypted_api_key,
      maskedKey: r.masked_key,
      baseUrl: r.base_url,
      enabled: Boolean(r.enabled),
      defaultModelId: r.default_model_id,
      lastVerifiedAt: r.last_verified_at ? iso(r.last_verified_at) : null,
      lastError: r.last_error,
      createdAt: iso(r.created_at),
      updatedAt: iso(r.updated_at),
    };
  }

  async upsertModels(tenantId: string, models: ModelCapabilities[]): Promise<void> {
    for (const m of models) {
      await this.pool.query(
        `INSERT INTO model_registry (id, tenant_id, provider, model_id, display_name, available, enabled, context_window, max_output_tokens, supports_tools, supports_streaming, supports_images, supports_files, supports_structured_output, pricing_json, last_verified_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16)
         ON CONFLICT (tenant_id, provider, model_id) DO UPDATE SET
           display_name = EXCLUDED.display_name,
           available = EXCLUDED.available,
           context_window = EXCLUDED.context_window,
           max_output_tokens = EXCLUDED.max_output_tokens,
           supports_tools = EXCLUDED.supports_tools,
           supports_streaming = EXCLUDED.supports_streaming,
           supports_images = EXCLUDED.supports_images,
           supports_files = EXCLUDED.supports_files,
           supports_structured_output = EXCLUDED.supports_structured_output,
           pricing_json = EXCLUDED.pricing_json,
           last_verified_at = EXCLUDED.last_verified_at`,
        [
          uid('mdl'),
          tenantId,
          m.provider,
          m.modelId,
          m.displayName,
          m.available,
          m.enabled,
          m.contextWindow ?? null,
          m.maxOutputTokens ?? null,
          m.supportsTools,
          m.supportsStreaming,
          m.supportsImages,
          m.supportsFiles,
          m.supportsStructuredOutput,
          m.pricing ? JSON.stringify(m.pricing) : null,
          m.lastVerifiedAt ?? new Date().toISOString(),
        ],
      );
    }
  }

  async listModels(tenantId: string, provider?: ProviderId): Promise<ModelCapabilities[]> {
    const { rows } = provider
      ? await this.pool.query('SELECT * FROM model_registry WHERE tenant_id = $1 AND provider = $2 ORDER BY model_id ASC', [
          tenantId,
          provider,
        ])
      : await this.pool.query('SELECT * FROM model_registry WHERE tenant_id = $1 ORDER BY provider ASC, model_id ASC', [
          tenantId,
        ]);
    return rows.map((r) => ({
      provider: r.provider,
      modelId: r.model_id,
      displayName: r.display_name,
      available: Boolean(r.available),
      enabled: Boolean(r.enabled),
      contextWindow: r.context_window ?? undefined,
      maxOutputTokens: r.max_output_tokens ?? undefined,
      supportsTools: Boolean(r.supports_tools),
      supportsStreaming: Boolean(r.supports_streaming),
      supportsImages: Boolean(r.supports_images),
      supportsFiles: Boolean(r.supports_files),
      supportsStructuredOutput: Boolean(r.supports_structured_output),
      pricing: r.pricing_json ?? undefined,
      lastVerifiedAt: r.last_verified_at ? iso(r.last_verified_at) : undefined,
    }));
  }

  async setModelEnabled(
    tenantId: string,
    provider: ProviderId,
    modelId: string,
    enabled: boolean,
  ): Promise<boolean> {
    const res = await this.pool.query(
      'UPDATE model_registry SET enabled = $1 WHERE tenant_id = $2 AND provider = $3 AND model_id = $4',
      [enabled, tenantId, provider, modelId],
    );
    return (res.rowCount ?? 0) > 0;
  }

  async recordApiUsage(input: Omit<ApiUsageRecord, 'id' | 'createdAt'>): Promise<ApiUsageRecord> {
    const id = uid('usg');
    const { rows } = await this.pool.query(
      `INSERT INTO api_usage (id, tenant_id, user_id, project_id, task_id, provider, model_id, input_tokens, output_tokens, total_tokens, estimated_cost_usd, status, error_code)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING *`,
      [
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
      ],
    );
    return { ...input, id, createdAt: iso(rows[0].created_at) };
  }

  async listApiUsage(tenantId: string, limit = 100): Promise<ApiUsageRecord[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM api_usage WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT $2',
      [tenantId, limit],
    );
    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      userId: r.user_id,
      projectId: r.project_id,
      taskId: r.task_id,
      provider: r.provider,
      modelId: r.model_id,
      inputTokens: r.input_tokens,
      outputTokens: r.output_tokens,
      totalTokens: r.total_tokens,
      estimatedCostUsd: r.estimated_cost_usd,
      status: r.status,
      errorCode: r.error_code,
      createdAt: iso(r.created_at),
    }));
  }

  async getUsageSummary(tenantId: string): Promise<{
    dailyCostUsd: number;
    monthlyCostUsd: number;
    totalTokens: number;
    requestCount: number;
  }> {
    const { rows: dRows } = await this.pool.query(
      "SELECT COALESCE(SUM(estimated_cost_usd), 0) AS cost FROM api_usage WHERE tenant_id = $1 AND created_at >= date_trunc('day', NOW())",
      [tenantId],
    );
    const { rows: mRows } = await this.pool.query(
      "SELECT COALESCE(SUM(estimated_cost_usd), 0) AS cost, COALESCE(SUM(total_tokens), 0) AS tokens, COUNT(*) AS cnt FROM api_usage WHERE tenant_id = $1 AND created_at >= date_trunc('month', NOW())",
      [tenantId],
    );
    return {
      dailyCostUsd: Number(dRows[0]?.cost ?? 0),
      monthlyCostUsd: Number(mRows[0]?.cost ?? 0),
      totalTokens: Number(mRows[0]?.tokens ?? 0),
      requestCount: Number(mRows[0]?.cnt ?? 0),
    };
  }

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
    const { rows } = await this.pool.query(
      `INSERT INTO agent_tasks (id, tenant_id, user_id, project_id, conversation_id, original_request, provider, model_id, mode, state, max_iterations, max_tool_calls)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'queued', $10, $11) RETURNING *`,
      [
        id,
        input.tenantId,
        input.userId,
        input.projectId ?? null,
        input.conversationId ?? null,
        input.originalRequest,
        input.provider ?? null,
        input.modelId ?? null,
        input.mode,
        input.maxIterations ?? 12,
        input.maxToolCalls ?? 40,
      ],
    );
    return this.mapTask(rows[0]);
  }

  async getTask(tenantId: string, taskId: string): Promise<AgentTaskRecord | null> {
    const { rows } = await this.pool.query('SELECT * FROM agent_tasks WHERE tenant_id = $1 AND id = $2', [
      tenantId,
      taskId,
    ]);
    return rows[0] ? this.mapTask(rows[0]) : null;
  }

  async listTasks(tenantId: string, projectId?: string): Promise<AgentTaskRecord[]> {
    const { rows } = projectId
      ? await this.pool.query('SELECT * FROM agent_tasks WHERE tenant_id = $1 AND project_id = $2 ORDER BY created_at DESC', [
          tenantId,
          projectId,
        ])
      : await this.pool.query('SELECT * FROM agent_tasks WHERE tenant_id = $1 ORDER BY created_at DESC', [tenantId]);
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
    const { rows } = await this.pool.query(
      `UPDATE agent_tasks SET state = $1, current_plan = $2::jsonb, current_step_id = $3, result_summary = $4,
        error_message = $5, retry_count = $6, tool_calls_used = $7, started_at = $8, completed_at = $9, updated_at = NOW()
       WHERE tenant_id = $10 AND id = $11 RETURNING *`,
      [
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
        tenantId,
        taskId,
      ],
    );
    return rows[0] ? this.mapTask(rows[0]) : null;
  }

  private mapTask(r: Record<string, any>): AgentTaskRecord {
    return {
      id: r.id,
      tenantId: r.tenant_id,
      userId: r.user_id,
      projectId: r.project_id,
      conversationId: r.conversation_id,
      originalRequest: r.original_request,
      provider: r.provider,
      modelId: r.model_id,
      mode: r.mode,
      state: r.state,
      currentPlan: r.current_plan,
      currentStepId: r.current_step_id,
      resultSummary: r.result_summary,
      errorMessage: r.error_message,
      retryCount: r.retry_count,
      maxIterations: r.max_iterations,
      maxToolCalls: r.max_tool_calls,
      toolCallsUsed: r.tool_calls_used,
      startedAt: r.started_at ? iso(r.started_at) : null,
      completedAt: r.completed_at ? iso(r.completed_at) : null,
      createdAt: iso(r.created_at),
      updatedAt: iso(r.updated_at),
    };
  }

  async upsertTaskSteps(
    tenantId: string,
    taskId: string,
    steps: Array<{ stepOrder: number; stepId: string; objective: string; status: string; observation?: string | null }>,
  ): Promise<AgentStepRecord[]> {
    await this.pool.query('DELETE FROM agent_steps WHERE tenant_id = $1 AND task_id = $2', [tenantId, taskId]);
    for (const s of steps) {
      await this.pool.query(
        'INSERT INTO agent_steps (id, tenant_id, task_id, step_order, step_id, objective, status, observation) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
        [uid('stp'), tenantId, taskId, s.stepOrder, s.stepId, s.objective, s.status, s.observation ?? null],
      );
    }
    return await this.listTaskSteps(tenantId, taskId);
  }

  async listTaskSteps(tenantId: string, taskId: string): Promise<AgentStepRecord[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM agent_steps WHERE tenant_id = $1 AND task_id = $2 ORDER BY step_order ASC',
      [tenantId, taskId],
    );
    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      taskId: r.task_id,
      stepOrder: r.step_order,
      stepId: r.step_id,
      objective: r.objective,
      status: r.status,
      observation: r.observation,
      createdAt: iso(r.created_at),
      updatedAt: iso(r.updated_at),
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
    const { rows } = await this.pool.query(
      `INSERT INTO tool_calls (id, tenant_id, task_id, step_id, tool_name, input_json, output_json, status, idempotency_key, duration_ms, error_message)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10, $11) RETURNING *`,
      [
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
      ],
    );
    return this.mapToolCall(rows[0]);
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
    const { rows: existingRows } = await this.pool.query(
      'SELECT * FROM tool_calls WHERE tenant_id = $1 AND id = $2',
      [tenantId, toolCallId],
    );
    if (!existingRows[0]) return null;
    const current = this.mapToolCall(existingRows[0]);
    const { rows } = await this.pool.query(
      `UPDATE tool_calls SET output_json = $1::jsonb, status = $2, duration_ms = $3, error_message = $4
       WHERE tenant_id = $5 AND id = $6 RETURNING *`,
      [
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
      ],
    );
    return rows[0] ? this.mapToolCall(rows[0]) : null;
  }

  async listToolCalls(tenantId: string, taskId: string): Promise<ToolCallRecord[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM tool_calls WHERE tenant_id = $1 AND task_id = $2 ORDER BY created_at ASC',
      [tenantId, taskId],
    );
    return rows.map((r) => this.mapToolCall(r));
  }

  async findToolCallByIdempotencyKey(
    tenantId: string,
    taskId: string,
    idempotencyKey: string,
  ): Promise<ToolCallRecord | null> {
    const { rows } = await this.pool.query(
      'SELECT * FROM tool_calls WHERE tenant_id = $1 AND task_id = $2 AND idempotency_key = $3 LIMIT 1',
      [tenantId, taskId, idempotencyKey],
    );
    return rows[0] ? this.mapToolCall(rows[0]) : null;
  }

  private mapToolCall(r: Record<string, any>): ToolCallRecord {
    return {
      id: r.id,
      tenantId: r.tenant_id,
      taskId: r.task_id,
      stepId: r.step_id,
      toolName: r.tool_name,
      inputJson: r.input_json,
      outputJson: r.output_json,
      status: r.status,
      idempotencyKey: r.idempotency_key,
      durationMs: r.duration_ms,
      errorMessage: r.error_message,
      createdAt: iso(r.created_at),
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
    const { rows } = await this.pool.query(
      `INSERT INTO approval_requests (id, tenant_id, task_id, step_id, action_type, risk_level, summary, payload_json, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 'pending') RETURNING *`,
      [
        id,
        input.tenantId,
        input.taskId,
        input.stepId ?? null,
        input.actionType,
        input.riskLevel,
        input.summary,
        JSON.stringify(input.payloadJson),
      ],
    );
    return this.mapApproval(rows[0]);
  }

  async listApprovalRequests(tenantId: string, taskId: string): Promise<ApprovalRequestRecord[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM approval_requests WHERE tenant_id = $1 AND task_id = $2 ORDER BY created_at ASC',
      [tenantId, taskId],
    );
    return rows.map((r) => this.mapApproval(r));
  }

  async decideApprovalRequest(
    tenantId: string,
    approvalId: string,
    decision: { status: 'approved' | 'rejected'; decidedBy: string; note?: string },
  ): Promise<ApprovalRequestRecord | null> {
    const { rows } = await this.pool.query(
      `UPDATE approval_requests SET status = $1, decided_by = $2, decision_note = $3, decided_at = NOW()
       WHERE tenant_id = $4 AND id = $5 AND status = 'pending' RETURNING *`,
      [decision.status, decision.decidedBy, decision.note ?? null, tenantId, approvalId],
    );
    return rows[0] ? this.mapApproval(rows[0]) : null;
  }

  private mapApproval(r: Record<string, any>): ApprovalRequestRecord {
    return {
      id: r.id,
      tenantId: r.tenant_id,
      taskId: r.task_id,
      stepId: r.step_id,
      actionType: r.action_type,
      riskLevel: r.risk_level,
      summary: r.summary,
      payloadJson: r.payload_json,
      status: r.status,
      decidedBy: r.decided_by,
      decisionNote: r.decision_note,
      decidedAt: r.decided_at ? iso(r.decided_at) : null,
      createdAt: iso(r.created_at),
    };
  }

  async createCheckpoint(input: {
    tenantId: string;
    projectId: string;
    taskId?: string | null;
    label: string;
  }): Promise<CheckpointRecord> {
    const id = uid('chk');
    const { rows } = await this.pool.query(
      'INSERT INTO checkpoints (id, tenant_id, project_id, task_id, label) VALUES ($1, $2, $3, $4, $5) RETURNING *',
      [id, input.tenantId, input.projectId, input.taskId ?? null, input.label],
    );
    const r = rows[0];
    return { id: r.id, tenantId: r.tenant_id, projectId: r.project_id, taskId: r.task_id, label: r.label, createdAt: iso(r.created_at) };
  }

  async listCheckpoints(tenantId: string, projectId: string): Promise<CheckpointRecord[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM checkpoints WHERE tenant_id = $1 AND project_id = $2 ORDER BY created_at DESC',
      [tenantId, projectId],
    );
    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      projectId: r.project_id,
      taskId: r.task_id,
      label: r.label,
      createdAt: iso(r.created_at),
    }));
  }

  async getCheckpoint(tenantId: string, checkpointId: string): Promise<CheckpointRecord | null> {
    const { rows } = await this.pool.query('SELECT * FROM checkpoints WHERE tenant_id = $1 AND id = $2', [
      tenantId,
      checkpointId,
    ]);
    const r = rows[0];
    return r
      ? { id: r.id, tenantId: r.tenant_id, projectId: r.project_id, taskId: r.task_id, label: r.label, createdAt: iso(r.created_at) }
      : null;
  }

  async recordFileChange(input: Omit<FileChangeRecord, 'id' | 'createdAt'>): Promise<FileChangeRecord> {
    const id = uid('fch');
    const { rows } = await this.pool.query(
      `INSERT INTO file_changes (id, tenant_id, checkpoint_id, task_id, project_id, relative_path, operation, before_content, after_content, before_hash, after_hash, unified_diff)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
      [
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
      ],
    );
    return { ...input, id, createdAt: iso(rows[0].created_at) };
  }

  async listFileChangesForCheckpoint(tenantId: string, checkpointId: string): Promise<FileChangeRecord[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM file_changes WHERE tenant_id = $1 AND checkpoint_id = $2 ORDER BY created_at ASC',
      [tenantId, checkpointId],
    );
    return rows.map((r) => this.mapFileChange(r));
  }

  async listFileChangesForTask(tenantId: string, taskId: string): Promise<FileChangeRecord[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM file_changes WHERE tenant_id = $1 AND task_id = $2 ORDER BY created_at ASC',
      [tenantId, taskId],
    );
    return rows.map((r) => this.mapFileChange(r));
  }

  private mapFileChange(r: Record<string, any>): FileChangeRecord {
    return {
      id: r.id,
      tenantId: r.tenant_id,
      checkpointId: r.checkpoint_id,
      taskId: r.task_id,
      projectId: r.project_id,
      relativePath: r.relative_path,
      operation: r.operation,
      beforeContent: r.before_content,
      afterContent: r.after_content,
      beforeHash: r.before_hash,
      afterHash: r.after_hash,
      unifiedDiff: r.unified_diff,
      createdAt: iso(r.created_at),
    };
  }

  async upsertSkill(input: Omit<SkillRecord, 'id' | 'createdAt'>): Promise<SkillRecord> {
    const { rows } = await this.pool.query(
      `INSERT INTO skills (id, tenant_id, name, version, description, instructions, permissions, enabled)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
       ON CONFLICT (tenant_id, name) DO UPDATE SET
         version = EXCLUDED.version, description = EXCLUDED.description, instructions = EXCLUDED.instructions,
         permissions = EXCLUDED.permissions, enabled = EXCLUDED.enabled
       RETURNING *`,
      [uid('skl'), input.tenantId, input.name, input.version, input.description, input.instructions, JSON.stringify(input.permissions), input.enabled],
    );
    const r = rows[0];
    return {
      id: r.id,
      tenantId: r.tenant_id,
      name: r.name,
      version: r.version,
      description: r.description,
      instructions: r.instructions,
      permissions: r.permissions,
      enabled: Boolean(r.enabled),
      createdAt: iso(r.created_at),
    };
  }

  async listSkills(tenantId: string): Promise<SkillRecord[]> {
    const { rows } = await this.pool.query('SELECT * FROM skills WHERE tenant_id = $1 ORDER BY name ASC', [tenantId]);
    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      name: r.name,
      version: r.version,
      description: r.description,
      instructions: r.instructions,
      permissions: r.permissions,
      enabled: Boolean(r.enabled),
      createdAt: iso(r.created_at),
    }));
  }

  async setSkillEnabled(tenantId: string, skillId: string, enabled: boolean): Promise<boolean> {
    const res = await this.pool.query('UPDATE skills SET enabled = $1 WHERE tenant_id = $2 AND id = $3', [
      enabled,
      tenantId,
      skillId,
    ]);
    return (res.rowCount ?? 0) > 0;
  }

  async upsertInstruction(input: Omit<AgentInstructionRecord, 'id' | 'updatedAt'>): Promise<AgentInstructionRecord> {
    const id = uid('ins');
    const { rows } = await this.pool.query(
      `INSERT INTO agent_instructions (id, tenant_id, scope, project_id, agent_role, content, enabled)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [id, input.tenantId, input.scope, input.projectId, input.agentRole, input.content, input.enabled],
    );
    return { ...input, id, updatedAt: iso(rows[0].updated_at) };
  }

  async listInstructions(tenantId: string, projectId?: string): Promise<AgentInstructionRecord[]> {
    const { rows } = projectId
      ? await this.pool.query(
          'SELECT * FROM agent_instructions WHERE tenant_id = $1 AND (project_id IS NULL OR project_id = $2) ORDER BY updated_at DESC',
          [tenantId, projectId],
        )
      : await this.pool.query('SELECT * FROM agent_instructions WHERE tenant_id = $1 ORDER BY updated_at DESC', [
          tenantId,
        ]);
    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      scope: r.scope,
      projectId: r.project_id,
      agentRole: r.agent_role,
      content: r.content,
      enabled: Boolean(r.enabled),
      updatedAt: iso(r.updated_at),
    }));
  }

  async createKnowledgeDocument(input: {
    tenantId: string;
    projectId?: string | null;
    title: string;
    sourceType: 'upload' | 'crawl' | 'project';
    sourceUri: string;
    sha256: string;
    chunks: Array<{ chunkIndex: number; content: string; embedding?: number[] | null; metadata?: Record<string, unknown> | null }>;
  }): Promise<KnowledgeDocumentRecord> {
    const id = uid('kdc');
    const { rows } = await this.pool.query(
      `INSERT INTO knowledge_documents (id, tenant_id, project_id, title, source_type, source_uri, sha256, chunk_count)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [id, input.tenantId, input.projectId ?? null, input.title, input.sourceType, input.sourceUri, input.sha256, input.chunks.length],
    );
    for (const c of input.chunks) {
      await this.pool.query(
        'INSERT INTO knowledge_chunks (id, tenant_id, document_id, chunk_index, content, embedding_json, metadata_json) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)',
        [
          uid('kch'),
          input.tenantId,
          id,
          c.chunkIndex,
          c.content,
          c.embedding ? JSON.stringify(c.embedding) : null,
          c.metadata ? JSON.stringify(c.metadata) : null,
        ],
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
      createdAt: iso(rows[0].created_at),
    };
  }

  async listKnowledgeDocuments(tenantId: string, projectId?: string): Promise<KnowledgeDocumentRecord[]> {
    const { rows } = projectId
      ? await this.pool.query(
          'SELECT * FROM knowledge_documents WHERE tenant_id = $1 AND project_id = $2 ORDER BY created_at DESC',
          [tenantId, projectId],
        )
      : await this.pool.query('SELECT * FROM knowledge_documents WHERE tenant_id = $1 ORDER BY created_at DESC', [
          tenantId,
        ]);
    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      projectId: r.project_id,
      title: r.title,
      sourceType: r.source_type,
      sourceUri: r.source_uri,
      sha256: r.sha256,
      chunkCount: r.chunk_count,
      createdAt: iso(r.created_at),
    }));
  }

  async deleteKnowledgeDocument(tenantId: string, documentId: string): Promise<boolean> {
    const res = await this.pool.query('DELETE FROM knowledge_documents WHERE tenant_id = $1 AND id = $2', [
      tenantId,
      documentId,
    ]);
    return (res.rowCount ?? 0) > 0;
  }

  async searchKnowledgeChunks(
    tenantId: string,
    query: string,
    options: { projectId?: string; queryEmbedding?: number[]; limit?: number } = {},
  ): Promise<Array<KnowledgeChunkRecord & { documentTitle: string; sourceUri: string; score: number }>> {
    const limit = options.limit ?? 8;
    const { rows } = options.projectId
      ? await this.pool.query(
          `SELECT c.*, d.title AS doc_title, d.source_uri FROM knowledge_chunks c
           JOIN knowledge_documents d ON d.id = c.document_id
           WHERE c.tenant_id = $1 AND (d.project_id IS NULL OR d.project_id = $2)`,
          [tenantId, options.projectId],
        )
      : await this.pool.query(
          `SELECT c.*, d.title AS doc_title, d.source_uri FROM knowledge_chunks c
           JOIN knowledge_documents d ON d.id = c.document_id WHERE c.tenant_id = $1`,
          [tenantId],
        );

    const terms = query
      .toLowerCase()
      .split(/[^a-z0-9_]+/)
      .filter((t) => t.length >= 2);
    return rows
      .map((r) => {
        const lower = String(r.content).toLowerCase();
        const hits = terms.filter((t) => lower.includes(t)).length;
        const kw = terms.length > 0 ? hits / terms.length : 0;
        const vec =
          options.queryEmbedding && r.embedding_json
            ? Math.max(0, cosineSimilarity(options.queryEmbedding, r.embedding_json))
            : 0;
        const score = options.queryEmbedding && r.embedding_json ? kw * 0.5 + vec * 0.5 : kw;
        return {
          id: r.id,
          tenantId: r.tenant_id,
          documentId: r.document_id,
          chunkIndex: r.chunk_index,
          content: r.content,
          embedding: r.embedding_json,
          metadata: r.metadata_json,
          documentTitle: r.doc_title,
          sourceUri: r.source_uri,
          score,
        };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  async createDataset(input: Omit<DatasetRecord, 'id' | 'createdAt'>): Promise<DatasetRecord> {
    const id = uid('dst');
    const { rows } = await this.pool.query(
      `INSERT INTO datasets (id, tenant_id, project_id, name, version, record_count, duplicate_count, sensitive_findings_count, records_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb) RETURNING *`,
      [
        id,
        input.tenantId,
        input.projectId,
        input.name,
        input.version,
        input.recordCount,
        input.duplicateCount,
        input.sensitiveFindingsCount,
        JSON.stringify(input.records),
      ],
    );
    return { ...input, id, createdAt: iso(rows[0].created_at) };
  }

  async listDatasets(tenantId: string): Promise<DatasetRecord[]> {
    const { rows } = await this.pool.query('SELECT * FROM datasets WHERE tenant_id = $1 ORDER BY created_at DESC', [
      tenantId,
    ]);
    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      projectId: r.project_id,
      name: r.name,
      version: r.version,
      recordCount: r.record_count,
      duplicateCount: r.duplicate_count,
      sensitiveFindingsCount: r.sensitive_findings_count,
      records: r.records_json,
      createdAt: iso(r.created_at),
    }));
  }

  async deleteDataset(tenantId: string, datasetId: string): Promise<boolean> {
    const res = await this.pool.query('DELETE FROM datasets WHERE tenant_id = $1 AND id = $2', [tenantId, datasetId]);
    return (res.rowCount ?? 0) > 0;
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
    const { rows } = await this.pool.query(
      `INSERT INTO crawl_jobs (id, tenant_id, project_id, seed_url, allowed_domains, max_depth, max_pages, status)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, 'queued') RETURNING *`,
      [id, input.tenantId, input.projectId ?? null, input.seedUrl, JSON.stringify(input.allowedDomains), input.maxDepth, input.maxPages],
    );
    return this.mapCrawlJob(rows[0]);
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
    const { rows: existing } = await this.pool.query('SELECT * FROM crawl_jobs WHERE tenant_id = $1 AND id = $2', [
      tenantId,
      jobId,
    ]);
    if (!existing[0]) return null;
    const cur = this.mapCrawlJob(existing[0]);
    const { rows } = await this.pool.query(
      `UPDATE crawl_jobs SET status = $1, pages_crawled = $2, results_json = $3::jsonb, errors_json = $4::jsonb, requests_issued = $5, error_message = $6, completed_at = $7
       WHERE tenant_id = $8 AND id = $9 RETURNING *`,
      [
        patch.status ?? cur.status,
        patch.pagesCrawled ?? cur.pagesCrawled,
        JSON.stringify(patch.results ?? cur.results),
        JSON.stringify(patch.errors ?? cur.errors),
        patch.requestsIssued ?? cur.requestsIssued,
        patch.errorMessage !== undefined ? patch.errorMessage : cur.errorMessage,
        patch.completedAt !== undefined ? patch.completedAt : cur.completedAt,
        tenantId,
        jobId,
      ],
    );
    return rows[0] ? this.mapCrawlJob(rows[0]) : null;
  }

  async listCrawlJobs(tenantId: string): Promise<CrawlJobRecord[]> {
    const { rows } = await this.pool.query('SELECT * FROM crawl_jobs WHERE tenant_id = $1 ORDER BY created_at DESC', [
      tenantId,
    ]);
    return rows.map((r) => this.mapCrawlJob(r));
  }

  private mapCrawlJob(r: Record<string, any>): CrawlJobRecord {
    return {
      id: r.id,
      tenantId: r.tenant_id,
      projectId: r.project_id,
      seedUrl: r.seed_url,
      allowedDomains: r.allowed_domains,
      maxDepth: r.max_depth,
      maxPages: r.max_pages,
      status: r.status,
      pagesCrawled: r.pages_crawled,
      results: r.results_json,
      errors: r.errors_json ?? [],
      requestsIssued: r.requests_issued ?? 0,
      errorMessage: r.error_message,
      createdAt: iso(r.created_at),
      completedAt: r.completed_at ? iso(r.completed_at) : null,
    };
  }

  async createGgufModel(input: Omit<GgufModelRecord, 'id' | 'createdAt'>): Promise<GgufModelRecord> {
    const id = uid('ggf');
    const { rows } = await this.pool.query(
      `INSERT INTO gguf_models (id, tenant_id, filename, file_path, sha256, size_bytes, architecture, quantization, tensor_count, metadata_json, status, compatibility_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12::jsonb) RETURNING *`,
      [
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
      ],
    );
    return { ...input, id, createdAt: iso(rows[0].created_at) };
  }

  async listGgufModels(tenantId: string): Promise<GgufModelRecord[]> {
    const { rows } = await this.pool.query('SELECT * FROM gguf_models WHERE tenant_id = $1 ORDER BY created_at DESC', [
      tenantId,
    ]);
    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      filename: r.filename,
      filePath: r.file_path,
      sha256: r.sha256,
      sizeBytes: r.size_bytes,
      architecture: r.architecture,
      quantization: r.quantization,
      tensorCount: r.tensor_count,
      metadata: r.metadata_json,
      status: r.status,
      compatibility: r.compatibility_json,
      createdAt: iso(r.created_at),
    }));
  }

  async getGgufModel(tenantId: string, modelRecordId: string): Promise<GgufModelRecord | null> {
    const { rows } = await this.pool.query('SELECT * FROM gguf_models WHERE tenant_id = $1 AND id = $2', [
      tenantId,
      modelRecordId,
    ]);
    const r = rows[0];
    return r
      ? {
          id: r.id,
          tenantId: r.tenant_id,
          filename: r.filename,
          filePath: r.file_path,
          sha256: r.sha256,
          sizeBytes: r.size_bytes,
          architecture: r.architecture,
          quantization: r.quantization,
          tensorCount: r.tensor_count,
          metadata: r.metadata_json,
          status: r.status,
          compatibility: r.compatibility_json,
          createdAt: iso(r.created_at),
        }
      : null;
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
    const { rows } = await this.pool.query(
      'INSERT INTO audit_logs (id, tenant_id, user_id, action, resource_type, resource_id, details_json) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb) RETURNING *',
      [id, input.tenantId, input.userId ?? null, input.action, input.resourceType, input.resourceId ?? null, input.details ? JSON.stringify(input.details) : null],
    );
    return { ...input, id, userId: input.userId ?? null, resourceId: input.resourceId ?? null, details: input.details ?? null, createdAt: iso(rows[0].created_at) };
  }

  async listAuditLogs(tenantId: string, limit = 100): Promise<AuditLogRecord[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM audit_logs WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT $2',
      [tenantId, limit],
    );
    return rows.map((r) => ({
      id: r.id,
      tenantId: r.tenant_id,
      userId: r.user_id,
      action: r.action,
      resourceType: r.resource_type,
      resourceId: r.resource_id,
      details: r.details_json,
      createdAt: iso(r.created_at),
    }));
  }
}
