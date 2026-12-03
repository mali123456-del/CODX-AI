import { Router } from 'express';
import { z } from 'zod';
import type { CodxStore } from '@codx/db';
import { getProviderAdapter, type ProviderAdapter } from '@codx/providers';
import {
  NotFoundError,
  ProviderIdSchema,
  decryptSecret,
  encryptSecret,
  maskSecret,
  type ProviderId,
  validateProviderBaseUrl,
  createPinnedProviderTransport,
} from '@codx/shared';
import { createAuthMiddleware, requireScope } from '../middleware/auth.js';
import { routeParam } from '../middleware/route-param.js';

const UpsertProviderSchema = z.object({
  provider: z.enum(['gemini', 'anthropic', 'openai', 'openai_compatible', 'groq', 'openrouter', 'deepseek', 'mistral', 'xai', 'together', 'fireworks', 'cerebras']),
  apiKey: z.string().min(4).max(500),
  baseUrl: z.string().url().optional().nullable(),
  enabled: z.boolean().default(true),
  defaultModelId: z.string().optional().nullable(),
  verifyConnection: z.boolean().default(false),
}).superRefine((body, ctx) => {
  if (body.provider === 'openai_compatible' && !body.baseUrl) {
    ctx.addIssue({ code: 'custom', path: ['baseUrl'], message: 'Base URL is required for an OpenAI-compatible gateway.' });
  }
});

const UpdateModelSchema = z.object({
  enabled: z.boolean(),
});

const UpdateBudgetsSchema = z.object({
  dailyBudgetUsd: z.number().min(0).nullable().optional(),
  monthlyBudgetUsd: z.number().min(0).nullable().optional(),
});

export function createProvidersRouter(
  store: CodxStore,
  encryptionKey: string,
  adapterResolver: (provider: ProviderId) => ProviderAdapter = getProviderAdapter,
): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(store);

  router.get('/providers', requireAuth, requireScope('models:read'), async (req, res, next) => {
    try {
      const configs = await store.listProviderConfigs(req.auth!.tenantId);
      res.json({
        providers: configs.map((c) => ({
          id: c.id,
          provider: c.provider,
          maskedKey: c.maskedKey,
          baseUrl: c.baseUrl,
          enabled: c.enabled,
          defaultModelId: c.defaultModelId,
          lastVerifiedAt: c.lastVerifiedAt,
          lastError: c.lastError,
          updatedAt: c.updatedAt,
        })),
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/providers', requireAuth, requireScope('models:write'), async (req, res, next) => {
    try {
      const body = UpsertProviderSchema.parse(req.body);
      if (body.baseUrl) {
        await validateProviderBaseUrl(body.baseUrl, { allowPrivateNetwork: body.provider === 'openai_compatible' });
      }
      const encryptedApiKey = encryptSecret(body.apiKey, encryptionKey);
      const maskedKey = maskSecret(body.apiKey);

      let lastVerifiedAt: string | null = null;
      let lastError: string | null = null;
      let discoveredCount = 0;

      if (body.verifyConnection) {
        try {
          const adapter = adapterResolver(body.provider);
          const transport = body.baseUrl
            ? await createPinnedProviderTransport(body.baseUrl, { allowPrivateNetwork: body.provider === 'openai_compatible' })
            : undefined;
          try {
            const models = await adapter.discoverModels(body.apiKey, { baseUrl: body.baseUrl, fetchImpl: transport?.fetch });
            await store.upsertModels(req.auth!.tenantId, models);
            discoveredCount = models.length;
            lastVerifiedAt = new Date().toISOString();
          } finally {
            await transport?.close();
          }
        } catch (err) {
          lastError = (err as Error).message;
        }
      }

      const saved = await store.upsertProviderConfig({
        tenantId: req.auth!.tenantId,
        provider: body.provider,
        encryptedApiKey,
        maskedKey,
        baseUrl: body.baseUrl ?? null,
        enabled: body.enabled,
        defaultModelId: body.defaultModelId ?? null,
        lastVerifiedAt,
        lastError,
      });

      await store.appendAuditLog({
        tenantId: req.auth!.tenantId,
        userId: req.auth!.userId,
        action: 'provider.configure',
        resourceType: 'provider',
        resourceId: body.provider,
        details: { verified: Boolean(lastVerifiedAt), discoveredCount },
      });

      res.status(201).json({
        provider: {
          id: saved.id,
          provider: saved.provider,
          maskedKey: saved.maskedKey,
          baseUrl: saved.baseUrl,
          enabled: saved.enabled,
          defaultModelId: saved.defaultModelId,
          lastVerifiedAt: saved.lastVerifiedAt,
          lastError: saved.lastError,
        },
        discoveredCount,
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/providers/:provider/discover', requireAuth, requireScope('models:write'), async (req, res, next) => {
    try {
      const provider = ProviderIdSchema.parse(routeParam(req.params, 'provider'));
      const config = await store.getProviderConfig(req.auth!.tenantId, provider);
      if (!config) {
        throw new NotFoundError(`Provider config for ${provider}`);
      }
      const apiKey = decryptSecret(config.encryptedApiKey, encryptionKey);
      const adapter = adapterResolver(provider);
      const transport = config.baseUrl
        ? await createPinnedProviderTransport(config.baseUrl, { allowPrivateNetwork: provider === 'openai_compatible' })
        : undefined;
      let models: Awaited<ReturnType<ProviderAdapter['discoverModels']>>;
      try {
        models = await adapter.discoverModels(apiKey, { baseUrl: config.baseUrl, fetchImpl: transport?.fetch });
      } finally {
        await transport?.close();
      }
      await store.upsertModels(req.auth!.tenantId, models);
      await store.upsertProviderConfig({
        tenantId: req.auth!.tenantId,
        provider,
        encryptedApiKey: config.encryptedApiKey,
        maskedKey: config.maskedKey,
        lastVerifiedAt: new Date().toISOString(),
        lastError: null,
      });
      res.json({ provider, discovered: models.length, models });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/providers/:provider', requireAuth, requireScope('models:write'), async (req, res, next) => {
    try {
      const provider = ProviderIdSchema.parse(routeParam(req.params, 'provider'));
      const deleted = await store.deleteProviderConfig(req.auth!.tenantId, provider);
      if (!deleted) throw new NotFoundError('Provider config');
      await store.appendAuditLog({
        tenantId: req.auth!.tenantId,
        userId: req.auth!.userId,
        action: 'provider.delete',
        resourceType: 'provider',
        resourceId: provider,
      });
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/models', requireAuth, requireScope('models:read'), async (req, res, next) => {
    try {
      const providerFilter = req.query.provider ? ProviderIdSchema.parse(req.query.provider) : undefined;
      const registered = await store.listModels(req.auth!.tenantId, providerFilter);
      // Only models returned by a configured provider's discovery endpoint are shown.
      // Unverified candidate names/capabilities must never look like real catalog entries.
      res.json({ models: registered });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/models/:provider/:modelId', requireAuth, requireScope('models:write'), async (req, res, next) => {
    try {
      const provider = ProviderIdSchema.parse(routeParam(req.params, 'provider'));
      const body = UpdateModelSchema.parse(req.body);
      const updated = await store.setModelEnabled(req.auth!.tenantId, provider, routeParam(req.params, 'modelId'), body.enabled);
      if (!updated) throw new NotFoundError('Model');
      res.json({ updated: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/usage', requireAuth, requireScope('usage:read'), async (req, res, next) => {
    try {
      const [summary, history, tenant] = await Promise.all([
        store.getUsageSummary(req.auth!.tenantId),
        store.listApiUsage(req.auth!.tenantId, 100),
        store.getTenantById(req.auth!.tenantId),
      ]);
      res.json({
        summary,
        budgets: {
          dailyBudgetUsd: tenant?.dailyBudgetUsd ?? null,
          monthlyBudgetUsd: tenant?.monthlyBudgetUsd ?? null,
        },
        history,
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/usage/budgets', requireAuth, requireScope('models:write'), async (req, res, next) => {
    try {
      const body = UpdateBudgetsSchema.parse(req.body);
      const updated = await store.updateTenantBudgets(req.auth!.tenantId, body);
      res.json({
        dailyBudgetUsd: updated.dailyBudgetUsd,
        monthlyBudgetUsd: updated.monthlyBudgetUsd,
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
