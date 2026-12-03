import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import type { CodxStore } from '@codx/db';
import {
  createValidatedDataset,
  ingestKnowledgeDocument,
  inspectGgufFile,
  retrieveKnowledgeWithCitations,
  runSecureCrawlJob,
} from '@codx/knowledge';
import { NotFoundError, ValidationError } from '@codx/shared';
import { createAuthMiddleware, requireScope } from '../middleware/auth.js';
import { routeParam } from '../middleware/route-param.js';

const IngestDocSchema = z.object({
  projectId: z.string().nullable().optional(),
  title: z.string().min(1).max(200),
  sourceType: z.enum(['upload', 'crawl', 'project']).default('upload'),
  sourceUri: z.string().min(1).max(500).default('manual://upload'),
  content: z.string().min(1).max(1_000_000),
});

const SearchKnowledgeSchema = z.object({
  query: z.string().min(1),
  projectId: z.string().optional(),
  limit: z.number().int().min(1).max(20).optional(),
});

const CreateDatasetSchema = z.object({
  projectId: z.string().nullable().optional(),
  name: z.string().min(1).max(120),
  records: z.array(z.record(z.string(), z.unknown())).min(1).max(10_000),
});

const CrawlRequestSchema = z.object({
  projectId: z.string().nullable().optional(),
  seedUrl: z.string().url(),
  allowedDomains: z.array(z.string()).optional(),
  maxDepth: z.number().int().min(0).max(3).default(1),
  maxPages: z.number().int().min(1).max(25).default(5),
});

const InspectGgufSchema = z.object({
  filePath: z.string().min(1),
});

const SkillSchema = z.object({
  name: z.string().min(1).max(100),
  version: z.string().min(1).max(30).default('1.0.0'),
  description: z.string().min(1).max(500),
  instructions: z.string().min(1).max(20_000),
  permissions: z.array(z.string()).default(['read']),
  enabled: z.boolean().default(true),
});

const InstructionSchema = z.object({
  scope: z.enum(['global', 'project', 'agent']),
  projectId: z.string().nullable().optional(),
  agentRole: z.string().nullable().optional(),
  content: z.string().min(1).max(20_000),
  enabled: z.boolean().default(true),
});

export function createKnowledgeRouter(store: CodxStore): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(store);

  router.get('/knowledge/documents', requireAuth, requireScope('knowledge:read'), async (req, res, next) => {
    try {
      const projectId = req.query.projectId ? String(req.query.projectId) : undefined;
      const documents = await store.listKnowledgeDocuments(req.auth!.tenantId, projectId);
      res.json({ documents });
    } catch (err) {
      next(err);
    }
  });

  router.post('/knowledge/documents', requireAuth, requireScope('knowledge:write'), async (req, res, next) => {
    try {
      const body = IngestDocSchema.parse(req.body);
      const doc = await ingestKnowledgeDocument({
        store,
        tenantId: req.auth!.tenantId,
        projectId: body.projectId ?? null,
        title: body.title,
        sourceType: body.sourceType,
        sourceUri: body.sourceUri,
        content: body.content,
      });
      res.status(201).json({ document: doc });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/knowledge/documents/:id', requireAuth, requireScope('knowledge:write'), async (req, res, next) => {
    try {
      const deleted = await store.deleteKnowledgeDocument(req.auth!.tenantId, routeParam(req.params, 'id'));
      if (!deleted) throw new NotFoundError('KnowledgeDocument');
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/knowledge/search', requireAuth, requireScope('knowledge:read'), async (req, res, next) => {
    try {
      const body = SearchKnowledgeSchema.parse(req.body);
      const result = await retrieveKnowledgeWithCitations({
        store,
        tenantId: req.auth!.tenantId,
        query: body.query,
        projectId: body.projectId,
        limit: body.limit,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/knowledge/datasets', requireAuth, requireScope('knowledge:read'), async (req, res, next) => {
    try {
      const datasets = await store.listDatasets(req.auth!.tenantId);
      res.json({ datasets });
    } catch (err) {
      next(err);
    }
  });

  router.post('/knowledge/datasets', requireAuth, requireScope('knowledge:write'), async (req, res, next) => {
    try {
      const body = CreateDatasetSchema.parse(req.body);
      const created = await createValidatedDataset({
        store,
        tenantId: req.auth!.tenantId,
        projectId: body.projectId ?? null,
        name: body.name,
        records: body.records,
      });
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/knowledge/datasets/:id', requireAuth, requireScope('knowledge:write'), async (req, res, next) => {
    try {
      const deleted = await store.deleteDataset(req.auth!.tenantId, routeParam(req.params, 'id'));
      if (!deleted) throw new NotFoundError('Dataset');
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/knowledge/crawl', requireAuth, requireScope('knowledge:read'), async (req, res, next) => {
    try {
      const jobs = await store.listCrawlJobs(req.auth!.tenantId);
      res.json({ jobs });
    } catch (err) {
      next(err);
    }
  });

  router.post('/knowledge/crawl', requireAuth, requireScope('knowledge:write'), async (req, res, next) => {
    try {
      const body = CrawlRequestSchema.parse(req.body);
      const job = await runSecureCrawlJob({
        store,
        tenantId: req.auth!.tenantId,
        projectId: body.projectId ?? null,
        seedUrl: body.seedUrl,
        allowedDomains: body.allowedDomains,
        maxDepth: body.maxDepth,
        maxPages: body.maxPages,
      });
      res.status(201).json({ job });
    } catch (err) {
      next(err);
    }
  });

  router.get('/gguf', requireAuth, requireScope('models:read'), async (req, res, next) => {
    try {
      const models = await store.listGgufModels(req.auth!.tenantId);
      res.json({ models });
    } catch (err) {
      next(err);
    }
  });

  router.post('/gguf/inspect', requireAuth, requireScope('models:write'), async (req, res, next) => {
    try {
      const body = InspectGgufSchema.parse(req.body);
      if (path.extname(body.filePath).toLowerCase() !== '.gguf') {
        throw new ValidationError('Only .gguf files can be inspected');
      }
      const inspection = await inspectGgufFile(path.resolve(body.filePath));
      const record = await store.createGgufModel({
        tenantId: req.auth!.tenantId,
        filename: inspection.filename,
        filePath: inspection.filePath,
        sha256: inspection.sha256,
        sizeBytes: inspection.sizeBytes,
        architecture: inspection.architecture,
        quantization: inspection.quantization,
        tensorCount: inspection.tensorCount,
        metadata: inspection.metadata,
        status: inspection.status,
        compatibility: {
          ...inspection.compatibility,
          hardware: inspection.hardware,
          runtimeDetection: inspection.runtimeDetection,
        },
      });
      res.status(201).json({ model: record, inspection });
    } catch (err) {
      next(err);
    }
  });

  router.get('/skills', requireAuth, requireScope('projects:read'), async (req, res, next) => {
    try {
      const skills = await store.listSkills(req.auth!.tenantId);
      res.json({ skills });
    } catch (err) {
      next(err);
    }
  });

  router.post('/skills', requireAuth, requireScope('projects:write'), async (req, res, next) => {
    try {
      const body = SkillSchema.parse(req.body);
      const skill = await store.upsertSkill({
        tenantId: req.auth!.tenantId,
        name: body.name,
        version: body.version,
        description: body.description,
        instructions: body.instructions,
        permissions: body.permissions,
        enabled: body.enabled,
      });
      res.status(201).json({ skill });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/skills/:id', requireAuth, requireScope('projects:write'), async (req, res, next) => {
    try {
      const enabled = z.object({ enabled: z.boolean() }).parse(req.body).enabled;
      const updated = await store.setSkillEnabled(req.auth!.tenantId, routeParam(req.params, 'id'), enabled);
      if (!updated) throw new NotFoundError('Skill');
      res.json({ updated: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/instructions', requireAuth, requireScope('projects:read'), async (req, res, next) => {
    try {
      const projectId = req.query.projectId ? String(req.query.projectId) : undefined;
      const instructions = await store.listInstructions(req.auth!.tenantId, projectId);
      res.json({ instructions });
    } catch (err) {
      next(err);
    }
  });

  router.post('/instructions', requireAuth, requireScope('projects:write'), async (req, res, next) => {
    try {
      const body = InstructionSchema.parse(req.body);
      const instruction = await store.upsertInstruction({
        tenantId: req.auth!.tenantId,
        scope: body.scope,
        projectId: body.projectId ?? null,
        agentRole: body.agentRole ?? null,
        content: body.content,
        enabled: body.enabled,
      });
      res.status(201).json({ instruction });
    } catch (err) {
      next(err);
    }
  });

  router.get('/audit-logs', requireAuth, requireScope('usage:read'), async (req, res, next) => {
    try {
      const logs = await store.listAuditLogs(req.auth!.tenantId, 100);
      res.json({ logs });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
