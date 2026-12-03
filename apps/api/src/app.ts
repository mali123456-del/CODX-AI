import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { AgentOrchestrator, type TaskPlanner } from '@codx/agent';
import type { CodxStore } from '@codx/db';
import type { ProviderId } from '@codx/shared';
import type { ProviderAdapter } from '@codx/providers';
import { errorHandler } from './middleware/error-handler.js';
import { buildOpenApiSpec } from './openapi.js';
import { createAuthRouter } from './routes/auth.js';
import { createConversationsRouter } from './routes/conversations.js';
import { createKnowledgeRouter } from './routes/knowledge.js';
import { createProjectsRouter } from './routes/projects.js';
import { createProvidersRouter } from './routes/providers.js';
import { createTasksRouter } from './routes/tasks.js';

export interface CreateAppOptions {
  store: CodxStore;
  encryptionKey: string;
  corsOrigin?: string;
  planner?: TaskPlanner;
  disableRateLimit?: boolean;
  providerAdapterResolver?: (provider: ProviderId) => ProviderAdapter;
}

export function createCodxApp(options: CreateAppOptions): Express {
  const app = express();

  app.use(helmet({ contentSecurityPolicy: false }));
  app.use(
    cors({
      origin: options.corsOrigin ?? process.env.CORS_ORIGIN ?? 'http://127.0.0.1:5173',
      credentials: true,
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '5mb' }));

  if (!options.disableRateLimit) {
    app.use(
      '/api/v1',
      rateLimit({
        windowMs: 60_000,
        limit: 300,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
      }),
    );
  }

  const orchestrator = new AgentOrchestrator({
    store: options.store,
    planner: options.planner,
  });

  app.get('/api/v1/health', (_req, res) => {
    res.json({
      status: 'ok',
      product: 'CODX AI',
      dialect: options.store.dialect,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/v1/openapi.json', (_req, res) => {
    res.json(buildOpenApiSpec());
  });

  app.use('/api/v1', createAuthRouter(options.store));
  app.use('/api/v1', createProvidersRouter(options.store, options.encryptionKey, options.providerAdapterResolver));
  app.use('/api/v1', createProjectsRouter(options.store));
  app.use('/api/v1', createConversationsRouter(options.store, options.encryptionKey, options.providerAdapterResolver));
  app.use('/api/v1', createTasksRouter(options.store, orchestrator));
  app.use('/api/v1', createKnowledgeRouter(options.store));

  app.use(errorHandler);
  return app;
}
