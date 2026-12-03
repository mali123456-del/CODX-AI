import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { restoreCheckpointSafe } from '@codx/agent';
import { CodebaseIndex, buildDependencyGraph, scanRepository, searchCodebase } from '@codx/codebase';
import type { CodxStore } from '@codx/db';
import {
  ConflictError,
  NotFoundError,
  ProviderIdSchema,
  ValidationError,
  assertSafeExistingPath,
} from '@codx/shared';
import { createAuthMiddleware, requireScope } from '../middleware/auth.js';
import { routeParam } from '../middleware/route-param.js';

const CreateProjectSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(1000).optional(),
  connectionType: z.enum(['local', 'upload', 'github']).default('local'),
  rootPath: z.string().optional().nullable(),
  githubRepo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/).optional().nullable(),
  githubBranch: z.string().max(100).optional().nullable(),
  instructions: z.string().max(10000).optional(),
});

const UpdateProjectSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  description: z.string().max(1000).optional(),
  instructions: z.string().max(10000).optional(),
  preferredProvider: ProviderIdSchema.nullable().optional(),
  preferredModel: z.string().nullable().optional(),
  archived: z.boolean().optional(),
  githubRepo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/).nullable().optional(),
  githubBranch: z.string().max(100).nullable().optional(),
});

function validateLocalRootPath(rawPath: string): string {
  const resolved = path.resolve(rawPath);
  const parsed = path.parse(resolved);
  if (resolved === parsed.root) {
    throw new ValidationError('Connecting a filesystem root directory directly is not permitted');
  }
  return resolved;
}

export function createProjectsRouter(store: CodxStore): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(store);
  const indexCache = new Map<string, CodebaseIndex>();

  router.get('/projects', requireAuth, requireScope('projects:read'), async (req, res, next) => {
    try {
      const includeArchived = req.query.includeArchived === 'true';
      const projects = await store.listProjects(req.auth!.tenantId, includeArchived);
      res.json({ projects });
    } catch (err) {
      next(err);
    }
  });

  router.post('/projects', requireAuth, requireScope('projects:write'), async (req, res, next) => {
    try {
      const body = CreateProjectSchema.parse(req.body);
      let validatedRoot: string | null = null;
      if (body.rootPath) {
        validatedRoot = validateLocalRootPath(body.rootPath);
        const stat = await fs.stat(validatedRoot).catch(() => null);
        if (!stat || !stat.isDirectory()) {
          throw new ValidationError(`Project rootPath does not exist or is not a directory: ${body.rootPath}`);
        }
      }

      const project = await store.createProject({
        tenantId: req.auth!.tenantId,
        name: body.name,
        description: body.description,
        connectionType: body.connectionType,
        rootPath: validatedRoot,
        githubRepo: body.githubRepo ?? null,
        githubBranch: body.githubBranch ?? null,
        instructions: body.instructions,
      });

      await store.appendAuditLog({
        tenantId: req.auth!.tenantId,
        userId: req.auth!.userId,
        action: 'project.create',
        resourceType: 'project',
        resourceId: project.id,
      });

      res.status(201).json({ project });
    } catch (err) {
      next(err);
    }
  });

  router.get('/projects/:id', requireAuth, requireScope('projects:read'), async (req, res, next) => {
    try {
      const project = await store.getProject(req.auth!.tenantId, routeParam(req.params, 'id'));
      if (!project) throw new NotFoundError('Project');
      const [tasks, checkpoints] = await Promise.all([
        store.listTasks(req.auth!.tenantId, project.id),
        store.listCheckpoints(req.auth!.tenantId, project.id),
      ]);
      res.json({ project, tasks, checkpoints });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/projects/:id', requireAuth, requireScope('projects:write'), async (req, res, next) => {
    try {
      const body = UpdateProjectSchema.parse(req.body);
      const updated = await store.updateProject(req.auth!.tenantId, routeParam(req.params, 'id'), body);
      if (!updated) throw new NotFoundError('Project');
      res.json({ project: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/projects/:id', requireAuth, requireScope('projects:write'), async (req, res, next) => {
    try {
      const deleted = await store.deleteProject(req.auth!.tenantId, routeParam(req.params, 'id'));
      if (!deleted) throw new NotFoundError('Project');
      indexCache.delete(routeParam(req.params, 'id'));
      await store.appendAuditLog({
        tenantId: req.auth!.tenantId,
        userId: req.auth!.userId,
        action: 'project.delete',
        resourceType: 'project',
        resourceId: routeParam(req.params, 'id'),
      });
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/projects/:id/scan', requireAuth, requireScope('files:read'), async (req, res, next) => {
    try {
      const project = await store.getProject(req.auth!.tenantId, routeParam(req.params, 'id'));
      if (!project) throw new NotFoundError('Project');
      if (!project.rootPath) {
        throw new ConflictError('Project has no local/workspace rootPath to scan');
      }
      const scan = await scanRepository(project.rootPath);
      const index = indexCache.get(project.id) ?? new CodebaseIndex(project.id, scan.rootPath);
      const stats = await index.indexFiles(scan.files);
      indexCache.set(project.id, index);

      await store.updateProject(req.auth!.tenantId, project.id, { indexStatus: 'indexed' });

      res.json({
        scan: {
          fileCount: scan.files.length,
          languages: scan.languages,
          frameworks: scan.frameworks,
          entryPoints: scan.entryPoints,
          buildScripts: scan.buildScripts,
          excludedSensitiveCount: scan.excludedSensitiveCount,
        },
        indexHealth: index.getHealth(),
        incrementalStats: stats,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/projects/:id/search', requireAuth, requireScope('files:read'), async (req, res, next) => {
    try {
      const project = await store.getProject(req.auth!.tenantId, routeParam(req.params, 'id'));
      if (!project) throw new NotFoundError('Project');
      if (!project.rootPath) throw new ConflictError('Project has no rootPath');
      const q = String(req.query.q ?? '').trim();
      const regex = req.query.regex === 'true';

      const textMatches = q ? await searchCodebase(project.rootPath, q, { regex, maxResults: 50 }) : [];
      let index = indexCache.get(project.id);
      if (!index) {
        const scan = await scanRepository(project.rootPath);
        index = new CodebaseIndex(project.id, scan.rootPath);
        await index.indexFiles(scan.files);
        indexCache.set(project.id, index);
      }
      const symbolMatches = q ? index.searchSymbols(q).slice(0, 50) : [];
      res.json({ textMatches, symbolMatches });
    } catch (err) {
      next(err);
    }
  });

  router.get('/projects/:id/graph', requireAuth, requireScope('files:read'), async (req, res, next) => {
    try {
      const project = await store.getProject(req.auth!.tenantId, routeParam(req.params, 'id'));
      if (!project) throw new NotFoundError('Project');
      if (!project.rootPath) throw new ConflictError('Project has no rootPath');
      let index = indexCache.get(project.id);
      if (!index) {
        const scan = await scanRepository(project.rootPath);
        index = new CodebaseIndex(project.id, scan.rootPath);
        await index.indexFiles(scan.files);
        indexCache.set(project.id, index);
      }
      const graph = buildDependencyGraph(index.getAllEntries());
      res.json({ graph });
    } catch (err) {
      next(err);
    }
  });

  router.get('/projects/:id/files', requireAuth, requireScope('files:read'), async (req, res, next) => {
    try {
      const project = await store.getProject(req.auth!.tenantId, routeParam(req.params, 'id'));
      if (!project) throw new NotFoundError('Project');
      if (!project.rootPath) return res.json({ files: [] });
      const scan = await scanRepository(project.rootPath);
      res.json({ files: scan.files, excludedSensitiveCount: scan.excludedSensitiveCount });
    } catch (err) {
      next(err);
    }
  });

  router.get('/projects/:id/file', requireAuth, requireScope('files:read'), async (req, res, next) => {
    try {
      const project = await store.getProject(req.auth!.tenantId, routeParam(req.params, 'id'));
      if (!project) throw new NotFoundError('Project');
      if (!project.rootPath) throw new ConflictError('Project has no rootPath');
      const relPath = String(req.query.path ?? '');
      const safePath = await assertSafeExistingPath(project.rootPath, relPath);
      const content = await fs.readFile(safePath, 'utf8');
      res.json({ path: relPath, content });
    } catch (err) {
      next(err);
    }
  });

  router.get('/projects/:id/checkpoints', requireAuth, requireScope('files:read'), async (req, res, next) => {
    try {
      const project = await store.getProject(req.auth!.tenantId, routeParam(req.params, 'id'));
      if (!project) throw new NotFoundError('Project');
      const checkpoints = await store.listCheckpoints(req.auth!.tenantId, project.id);
      res.json({ checkpoints });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/projects/:id/checkpoints/:checkpointId/restore',
    requireAuth,
    requireScope('files:write'),
    async (req, res, next) => {
      try {
        const project = await store.getProject(req.auth!.tenantId, routeParam(req.params, 'id'));
        if (!project) throw new NotFoundError('Project');
        if (!project.rootPath) throw new ConflictError('Project has no rootPath');
        const cp = await store.getCheckpoint(req.auth!.tenantId, routeParam(req.params, 'checkpointId'));
        if (!cp || cp.projectId !== project.id) throw new NotFoundError('Checkpoint');

        const result = await restoreCheckpointSafe({
          store,
          tenantId: req.auth!.tenantId,
          projectRoot: project.rootPath,
          checkpointId: cp.id,
          force: req.body?.force === true,
        });

        await store.appendAuditLog({
          tenantId: req.auth!.tenantId,
          userId: req.auth!.userId,
          action: 'checkpoint.restore',
          resourceType: 'checkpoint',
          resourceId: cp.id,
          details: result,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
