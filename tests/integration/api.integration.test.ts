import supertest from 'supertest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createCodxStore } from '@codx/db';
import type { ProviderAdapter, ProviderRequestOptions } from '@codx/providers';
import { ProviderError, encryptSecret } from '@codx/shared';
import { createCodxApp } from '../../apps/api/src/app.js';
import { AgentOrchestrator, restoreCheckpointSafe } from '@codx/agent';

const store = await createCodxStore({ dbMode: 'sqlite', sqlitePath: ':memory:' });
const encryptionKey = 'integration-test-encryption-key';
let streamMode: 'success' | 'error' | 'hold' = 'success';
let providerSawAbort = false;
const mockAdapter: ProviderAdapter = {
  provider: 'openai',
  displayName: 'Integration mock',
  async discoverModels() {
    return [{
      provider: 'openai', modelId: 'mock-chat', displayName: 'Mock Chat',
      available: true, enabled: true, supportsTools: false, supportsStreaming: true,
      supportsImages: false, supportsFiles: false, supportsStructuredOutput: false,
    }];
  },
  async generate() {
    return { provider: 'openai', modelId: 'mock-chat', content: 'mock response', toolCalls: [], finishReason: 'stop', usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 } };
  },
  async *stream(_request, _apiKey, options?: ProviderRequestOptions) {
    yield { type: 'text_delta' as const, textDelta: 'mock' };
    if (streamMode === 'hold') {
      await new Promise<void>((resolve) => {
        if (options?.signal?.aborted) {
          providerSawAbort = true;
          resolve();
        } else {
          options?.signal?.addEventListener('abort', () => {
            providerSawAbort = true;
            resolve();
          }, { once: true });
        }
      });
      return;
    }
    if (streamMode === 'error') throw new ProviderError('openai', 'upstream_error', 'Mock stream failure', 502, false);
    yield { type: 'usage' as const, usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
  },
};
const app = createCodxApp({
  store,
  encryptionKey,
  disableRateLimit: true,
  providerAdapterResolver: () => mockAdapter,
});
const api = supertest(app);
const server = createServer(app);
let baseUrl = '';
let accountCounter = 0;

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Integration server did not bind a TCP port');
  baseUrl = `http://127.0.0.1:${address.port}`;
});

async function register(name = 'Integration User') {
  accountCounter += 1;
  const response = await api.post('/api/v1/auth/register').send({
    email: `user-${accountCounter}@example.invalid`,
    name,
    password: 'integration-password-123',
  });
  expect(response.status).toBe(201);
  return {
    token: response.body.token as string,
    user: response.body.user as { id: string; email: string; name: string },
    tenantId: response.body.tenant.id as string,
  };
}

async function createChatFor(account: Awaited<ReturnType<typeof register>>) {
  await store.upsertProviderConfig({
    tenantId: account.tenantId,
    provider: 'openai',
    encryptedApiKey: encryptSecret('not-a-real-key', encryptionKey),
    maskedKey: '****',
    enabled: true,
  });
  await store.upsertModels(account.tenantId, [{
    provider: 'openai', modelId: 'mock-chat', displayName: 'Mock Chat',
    available: true, enabled: true, supportsTools: false, supportsStreaming: true,
    supportsImages: false, supportsFiles: false, supportsStructuredOutput: false,
  }]);
  const response = await api.post('/api/v1/conversations').set(bearer(account.token)).send({
    title: 'Mock provider chat', mode: 'ask', provider: 'openai', modelId: 'mock-chat',
  });
  expect(response.status).toBe(201);
  return response.body.conversation.id as string;
}

function bearer(token: string) {
  return { Authorization: `Bearer ${token}` };
}

afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await store.close();
});

describe('OpenAI-compatible gateway integration', () => {
  it('stores a gateway credential and discovers models through the pinned provider transport', async () => {
    const account = await register('Gateway Integration User');
    const gatewayServer = createServer((req, res) => {
      if (req.method === 'GET' && req.url === '/v1/models') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'gateway-fixture-chat' }] }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise<void>((resolve) => gatewayServer.listen(0, '127.0.0.1', resolve));
    const address = gatewayServer.address();
    if (!address || typeof address === 'string') throw new Error('Gateway fixture did not bind a TCP port');

    const gatewayApi = supertest(createCodxApp({ store, encryptionKey, disableRateLimit: true }));
    try {
      const configured = await gatewayApi.post('/api/v1/providers')
        .set(bearer(account.token))
        .send({
          provider: 'openai_compatible',
          apiKey: 'fixture-gateway-key',
          baseUrl: `http://127.0.0.1:${address.port}/v1`,
          enabled: true,
          verifyConnection: true,
        });

      expect(configured.status).toBe(201);
      expect(configured.body.discoveredCount).toBe(1);
      expect(configured.body.provider.provider).toBe('openai_compatible');

      const discovered = await gatewayApi.get('/api/v1/models').set(bearer(account.token));
      expect(discovered.status).toBe(200);
      expect(discovered.body.models).toMatchObject([
        { provider: 'openai_compatible', modelId: 'gateway-fixture-chat', available: true },
      ]);
    } finally {
      await new Promise<void>((resolve, reject) => gatewayServer.close((error) => error ? reject(error) : resolve()));
    }
  });
});

describe('API authentication and tenant-scoped resources', () => {
  it('registers, logs in, and rejects invalid credentials and missing authentication', async () => {
    const account = await register();
    const login = await api.post('/api/v1/auth/login').send({
      email: account.user.email,
      password: 'integration-password-123',
    });
    expect(login.status).toBe(200);
    expect(login.body.user.id).toBe(account.user.id);

    const invalidLogin = await api.post('/api/v1/auth/login').send({
      email: account.user.email,
      password: 'incorrect-password',
    });
    expect(invalidLogin.status).toBe(401);
    expect((await api.get('/api/v1/projects')).status).toBe(401);
    expect((await api.get('/api/v1/auth/me').set(bearer('invalid-token'))).status).toBe(401);
  });

  it('creates, reads, updates, and deletes projects without cross-tenant access', async () => {
    const owner = await register('Project Owner');
    const other = await register('Other Tenant');
    const created = await api.post('/api/v1/projects').set(bearer(owner.token)).send({ name: 'API Project' });
    expect(created.status).toBe(201);
    const projectId = created.body.project.id as string;

    const read = await api.get(`/api/v1/projects/${projectId}`).set(bearer(owner.token));
    expect(read.status).toBe(200);
    expect(read.body.project.name).toBe('API Project');

    const update = await api.patch(`/api/v1/projects/${projectId}`).set(bearer(owner.token)).send({ name: 'Updated API Project' });
    expect(update.status).toBe(200);
    expect(update.body.project.name).toBe('Updated API Project');

    const foreignRead = await api.get(`/api/v1/projects/${projectId}`).set(bearer(other.token));
    expect(foreignRead.status).toBe(404);

    const remove = await api.delete(`/api/v1/projects/${projectId}`).set(bearer(owner.token));
    expect(remove.status).toBe(200);
    expect(remove.body.deleted).toBe(true);
    expect((await api.get(`/api/v1/projects/${projectId}`).set(bearer(owner.token))).status).toBe(404);
  });

  it('creates, lists, reads, updates, and deletes conversations', async () => {
    const account = await register('Conversation User');
    const otherTenant = await register('Other Conversation Tenant');
    const auth = bearer(account.token);
    const created = await api.post('/api/v1/conversations').set(auth).send({ title: 'First chat', mode: 'ask' });
    expect(created.status).toBe(201);
    const conversationId = created.body.conversation.id as string;

    const list = await api.get('/api/v1/conversations').set(auth);
    expect(list.status).toBe(200);
    expect(list.body.conversations.map((item: { id: string }) => item.id)).toContain(conversationId);

    const read = await api.get(`/api/v1/conversations/${conversationId}`).set(auth);
    expect(read.status).toBe(200);
    expect(read.body.conversation.title).toBe('First chat');

    const attachment = await api.post(`/api/v1/conversations/${conversationId}/attachments`).set(auth).send({
      filename: 'notes.md', mimeType: 'text/markdown', contentText: 'A short fixture note.',
    });
    expect(attachment.status).toBe(201);
    expect(attachment.body.attachment).toMatchObject({ filename: 'notes.md', mimeType: 'text/markdown', sizeBytes: 21 });
    const duplicateAttachment = await api.post(`/api/v1/conversations/${conversationId}/attachments`).set(auth).send({
      filename: 'duplicate.md', mimeType: 'text/markdown', contentText: 'A short fixture note.',
    });
    expect(duplicateAttachment.status).toBe(400);
    const binaryAttachment = await api.post(`/api/v1/conversations/${conversationId}/attachments`).set(auth).send({
      filename: 'payload.bin', mimeType: 'application/octet-stream', contentText: 'x',
    });
    expect(binaryAttachment.status).toBe(400);

    const update = await api.patch(`/api/v1/conversations/${conversationId}`).set(auth).send({ title: 'Renamed chat' });
    expect(update.status).toBe(200);
    expect(update.body.conversation.title).toBe('Renamed chat');

    const search = await api.get('/api/v1/conversations?q=Renamed').set(auth);
    expect(search.status).toBe(200);
    expect(search.body.conversations.map((item: { id: string }) => item.id)).toContain(conversationId);
    const readWithAttachment = await api.get(`/api/v1/conversations/${conversationId}`).set(auth);
    expect(readWithAttachment.body.attachments).toHaveLength(1);
    expect(readWithAttachment.body.attachments[0].contentText).toBe('A short fixture note.');
    const otherTenantSearch = await api.get('/api/v1/conversations?q=Renamed').set(bearer(otherTenant.token));
    expect(otherTenantSearch.status).toBe(200);
    expect(otherTenantSearch.body.conversations).toEqual([]);

    const remove = await api.delete(`/api/v1/conversations/${conversationId}`).set(auth);
    expect(remove.status).toBe(200);
    expect(remove.body.deleted).toBe(true);
    expect((await api.get(`/api/v1/conversations/${conversationId}`).set(auth)).status).toBe(404);
  });

  it('rejects malformed route parameters with a consistent 400 response', async () => {
    const account = await register('Route User');
    const invalid = await api.get('/api/v1/projects/bad%20id').set(bearer(account.token));
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('discovers and persists models only for the authenticated tenant', async () => {
    const account = await register('Model Discovery User');
    const other = await register('Other Model Tenant');
    await store.upsertProviderConfig({
      tenantId: account.tenantId,
      provider: 'openai',
      encryptedApiKey: encryptSecret('mock-provider-key', encryptionKey),
      maskedKey: '****',
      enabled: true,
    });

    const unauthorized = await api.post('/api/v1/providers/openai/discover');
    expect(unauthorized.status).toBe(401);

    const discovered = await api.post('/api/v1/providers/openai/discover').set(bearer(account.token));
    expect(discovered.status).toBe(200);
    expect(discovered.body).toMatchObject({ provider: 'openai', discovered: 1 });
    expect(discovered.body.models[0]).toMatchObject({ modelId: 'mock-chat', available: true });
    expect((await store.listModels(account.tenantId, 'openai')).map((model) => model.modelId)).toEqual(['mock-chat']);
    expect(await store.listModels(other.tenantId, 'openai')).toEqual([]);

    const conversationId = await createChatFor(account);
    const unverifiedSelection = await api.post(`/api/v1/conversations/${conversationId}/messages`)
      .set(bearer(account.token)).send({ content: 'Do not silently substitute', provider: 'openai', modelId: 'unverified-model' });
    expect(unverifiedSelection.status).toBe(400);
    expect(unverifiedSelection.body.error.code).toBe('PROVIDER_MODEL_UNAVAILABLE');
  });

  it('streams mock-provider deltas and reports stream errors as SSE events', async () => {
    const account = await register('Streaming User');
    const conversationId = await createChatFor(account);
    streamMode = 'success';
    const success = await api.post(`/api/v1/conversations/${conversationId}/messages?stream=true`)
      .set(bearer(account.token)).set('Accept', 'text/event-stream').send({ content: 'Say hello', provider: 'openai', modelId: 'mock-chat' });
    expect(success.status).toBe(200);
    expect(success.headers['content-type']).toContain('text/event-stream');
    expect(success.text).toContain('event: delta');
    expect(success.text).toContain('"text":"mock"');
    expect(success.text).toContain('event: done');

    streamMode = 'error';
    const failed = await api.post(`/api/v1/conversations/${conversationId}/messages?stream=true`)
      .set(bearer(account.token)).set('Accept', 'text/event-stream').send({ content: 'Cause a mock failure', provider: 'openai', modelId: 'mock-chat' });
    expect(failed.status).toBe(200);
    expect(failed.text).toContain('event: error');
    expect(failed.text).toContain('Mock stream failure');
  });

  it('rejects unauthenticated streaming requests and cancels the provider when the client disconnects', async () => {
    const account = await register('Cancellation User');
    const conversationId = await createChatFor(account);
    const unauthorized = await api.post(`/api/v1/conversations/${conversationId}/messages?stream=true`)
      .set('Accept', 'text/event-stream').send({ content: 'No auth', provider: 'openai', modelId: 'mock-chat' });
    expect(unauthorized.status).toBe(401);

    providerSawAbort = false;
    streamMode = 'hold';
    const controller = new AbortController();
    const response = await fetch(`${baseUrl}/api/v1/conversations/${conversationId}/messages?stream=true`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${account.token}`, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ content: 'Disconnect after first chunk', provider: 'openai', modelId: 'mock-chat' }),
      signal: controller.signal,
    });
    expect(response.status).toBe(200);
    const reader = response.body?.getReader();
    expect(reader).toBeDefined();
    await reader!.read();
    controller.abort();
    await expect.poll(() => providerSawAbort, { timeout: 3000 }).toBe(true);
    streamMode = 'success';
  });

  it('does not write a planned file before approval and rejects direct execution without approval', async () => {
    const account = await register('Agent Approval User');
    const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'codx-agent-approval-'));
    try {
      const project = await store.createProject({
        tenantId: account.tenantId,
        name: 'Approval Fixture',
        connectionType: 'local',
        rootPath: projectRoot,
      });
      const task = await store.createTask({
        tenantId: account.tenantId,
        userId: account.user.id,
        projectId: project.id,
        originalRequest: 'Create a small file',
        mode: 'agent',
      });
      const orchestrator = new AgentOrchestrator({
        store,
        planner: async () => ({
          plan: {
            summary: 'Create one file after approval', assumptions: [], risks: [], testsToRun: [],
            steps: [{
              stepId: 'create-file', objective: 'Create a file', description: 'Write the requested fixture',
              requiredContext: [], requiredTools: ['create_file'], dependencies: [], risk: 'medium',
              permissionLevel: 'write', expectedResult: 'File exists', verificationProcedure: 'Check file content',
            }],
          },
          actions: [{ stepId: 'create-file', toolName: 'create_file', input: { relativePath: 'approval.txt', content: 'approved' } }],
        }),
      });

      const waiting = await orchestrator.startTask(account.tenantId, task.id, projectRoot);
      const target = path.join(projectRoot, 'approval.txt');
      expect(waiting.state).toBe('awaiting_approval');
      await expect(fs.access(target)).rejects.toThrow();

      await expect(orchestrator.executeActions(account.tenantId, waiting, [{
        stepId: 'create-file', toolName: 'create_file', input: { relativePath: 'approval.txt', content: 'bypass' },
      }], projectRoot)).rejects.toThrow('requires approval for this exact action');
      expect((await store.getTask(account.tenantId, task.id))?.state).toBe('awaiting_approval');
      await expect(fs.access(target)).rejects.toThrow();

      const approvals = await store.listApprovalRequests(account.tenantId, task.id);
      const rejected = await orchestrator.approveAndResume(
        account.tenantId, task.id, approvals[0]!.id, account.user.id, false, 'Reject fixture change', projectRoot,
      );
      expect(rejected.state).toBe('cancelled');
      await expect(fs.access(target)).rejects.toThrow();
    } finally {
      await fs.rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('does not treat approval of one payload as permission for a different file change', async () => {
    const account = await register('Approval Binding User');
    const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'codx-approval-binding-'));
    try {
      const project = await store.createProject({
        tenantId: account.tenantId, name: 'Approval Binding Fixture', connectionType: 'local', rootPath: projectRoot,
      });
      const task = await store.createTask({
        tenantId: account.tenantId, userId: account.user.id, projectId: project.id,
        originalRequest: 'Create the approved file', mode: 'agent',
      });
      const orchestrator = new AgentOrchestrator({
        store,
        planner: async () => ({
          plan: {
            summary: 'Create approved.txt', assumptions: [], risks: [], testsToRun: [],
            steps: [{
              stepId: 'create-approved', objective: 'Create a file', description: 'Create approved.txt',
              requiredContext: [], requiredTools: ['create_file'], dependencies: [], risk: 'medium',
              permissionLevel: 'write', expectedResult: 'approved.txt exists', verificationProcedure: 'Read it back',
            }],
          },
          actions: [{ stepId: 'create-approved', toolName: 'create_file', input: { relativePath: 'approved.txt', content: 'approved payload' } }],
        }),
      });

      const waiting = await orchestrator.startTask(account.tenantId, task.id, projectRoot);
      const [approval] = await store.listApprovalRequests(account.tenantId, task.id);
      expect(waiting.state).toBe('awaiting_approval');
      expect(approval).toBeDefined();
      await store.decideApprovalRequest(account.tenantId, approval!.id, {
        status: 'approved', decidedBy: account.user.id, note: 'Approve the exact planned content',
      });

      await expect(orchestrator.executeActions(account.tenantId, waiting, [{
        stepId: 'create-approved', toolName: 'create_file', input: { relativePath: 'different.txt', content: 'not approved' },
      }], projectRoot)).rejects.toThrow('requires approval for this exact action');
      expect((await store.getTask(account.tenantId, task.id))?.state).toBe('awaiting_approval');
      await expect(fs.access(path.join(projectRoot, 'different.txt'))).rejects.toThrow();
    } finally {
      await fs.rm(projectRoot, { recursive: true, force: true });
    }
  });

  it('executes an approved coding task, records its diff, and safely rolls it back', async () => {
    const account = await register('Approved Agent User');
    const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'codx-approved-task-'));
    const target = path.join(projectRoot, 'notes.txt');
    await fs.writeFile(target, 'before\n', 'utf8');
    try {
      const project = await store.createProject({
        tenantId: account.tenantId, name: 'Approved Task Fixture', connectionType: 'local', rootPath: projectRoot,
      });
      const task = await store.createTask({
        tenantId: account.tenantId, userId: account.user.id, projectId: project.id,
        originalRequest: 'Update notes after approval', mode: 'agent',
      });
      const orchestrator = new AgentOrchestrator({
        store,
        planner: async () => ({
          plan: {
            summary: 'Update notes.txt', assumptions: [], risks: [], testsToRun: [],
            steps: [{
              stepId: 'edit-notes', objective: 'Update notes', description: 'Replace the fixture text',
              requiredContext: [], requiredTools: ['edit_file'], dependencies: [], risk: 'medium',
              permissionLevel: 'write', expectedResult: 'Updated notes', verificationProcedure: 'Read notes.txt',
            }],
          },
          actions: [{ stepId: 'edit-notes', toolName: 'edit_file', input: { relativePath: 'notes.txt', newContent: 'after\n' } }],
        }),
      });

      const waiting = await orchestrator.startTask(account.tenantId, task.id, projectRoot);
      expect(waiting.state).toBe('awaiting_approval');
      expect(await fs.readFile(target, 'utf8')).toBe('before\n');
      const [approval] = await store.listApprovalRequests(account.tenantId, task.id);
      const completed = await orchestrator.approveAndResume(
        account.tenantId, task.id, approval!.id, account.user.id, true, 'Approved test change', projectRoot,
      );
      expect(completed.state).toBe('completed');
      expect(await fs.readFile(target, 'utf8')).toBe('after\n');

      const [change] = await store.listFileChangesForTask(account.tenantId, task.id);
      expect(change?.unifiedDiff).toContain('-before');
      expect(change?.unifiedDiff).toContain('+after');
      expect(change?.checkpointId).toBeTruthy();

      const restored = await restoreCheckpointSafe({
        store, tenantId: account.tenantId, projectRoot, checkpointId: change!.checkpointId!,
      });
      expect(restored.restoredFiles).toContain('notes.txt');
      expect(restored.skippedConflicts).toEqual([]);
      expect(await fs.readFile(target, 'utf8')).toBe('before\n');
    } finally {
      await fs.rm(projectRoot, { recursive: true, force: true });
    }
  });
});
