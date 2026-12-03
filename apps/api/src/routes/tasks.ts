import { Router } from 'express';
import { z } from 'zod';
import { AgentOrchestrator } from '@codx/agent';
import type { CodxStore } from '@codx/db';
import { AgentModeSchema, NotFoundError, ProviderIdSchema } from '@codx/shared';
import { createAuthMiddleware, requireScope } from '../middleware/auth.js';
import { routeParam } from '../middleware/route-param.js';

const CreateTaskSchema = z.object({
  projectId: z.string().nullable().optional(),
  conversationId: z.string().nullable().optional(),
  originalRequest: z.string().min(1).max(20_000),
  provider: ProviderIdSchema.nullable().optional(),
  modelId: z.string().nullable().optional(),
  mode: AgentModeSchema.default('plan'),
  maxIterations: z.number().int().min(1).max(50).optional(),
  maxToolCalls: z.number().int().min(1).max(200).optional(),
});

const ApproveTaskSchema = z.object({
  approvalId: z.string().min(1),
  approved: z.boolean(),
  note: z.string().max(1000).optional(),
});

export function createTasksRouter(store: CodxStore, orchestrator: AgentOrchestrator): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(store);

  async function resolveProjectRoot(tenantId: string, projectId: string | null): Promise<string | null> {
    if (!projectId) return null;
    const project = await store.getProject(tenantId, projectId);
    return project?.rootPath ?? null;
  }

  router.get('/tasks', requireAuth, requireScope('tasks:read'), async (req, res, next) => {
    try {
      const projectId = req.query.projectId ? String(req.query.projectId) : undefined;
      const tasks = await store.listTasks(req.auth!.tenantId, projectId);
      res.json({ tasks });
    } catch (err) {
      next(err);
    }
  });

  router.post('/tasks', requireAuth, requireScope('tasks:write'), async (req, res, next) => {
    try {
      const body = CreateTaskSchema.parse(req.body);
      if (body.projectId) {
        const proj = await store.getProject(req.auth!.tenantId, body.projectId);
        if (!proj) throw new NotFoundError('Project');
      }
      const task = await store.createTask({
        tenantId: req.auth!.tenantId,
        userId: req.auth!.userId,
        projectId: body.projectId ?? null,
        conversationId: body.conversationId ?? null,
        originalRequest: body.originalRequest,
        provider: body.provider ?? null,
        modelId: body.modelId ?? null,
        mode: body.mode,
        maxIterations: body.maxIterations,
        maxToolCalls: body.maxToolCalls,
      });
      await store.appendAuditLog({
        tenantId: req.auth!.tenantId,
        userId: req.auth!.userId,
        action: 'task.create',
        resourceType: 'agent_task',
        resourceId: task.id,
        details: { mode: task.mode },
      });
      res.status(201).json({ task });
    } catch (err) {
      next(err);
    }
  });

  router.get('/tasks/:id', requireAuth, requireScope('tasks:read'), async (req, res, next) => {
    try {
      const task = await store.getTask(req.auth!.tenantId, routeParam(req.params, 'id'));
      if (!task) throw new NotFoundError('AgentTask');
      const [steps, toolCalls, approvals, fileChanges] = await Promise.all([
        store.listTaskSteps(req.auth!.tenantId, task.id),
        store.listToolCalls(req.auth!.tenantId, task.id),
        store.listApprovalRequests(req.auth!.tenantId, task.id),
        store.listFileChangesForTask(req.auth!.tenantId, task.id),
      ]);
      res.json({ task, steps, toolCalls, approvals, fileChanges });
    } catch (err) {
      next(err);
    }
  });

  router.post('/tasks/:id/start', requireAuth, requireScope('tasks:write'), async (req, res, next) => {
    try {
      const existing = await store.getTask(req.auth!.tenantId, routeParam(req.params, 'id'));
      if (!existing) throw new NotFoundError('AgentTask');
      const root = await resolveProjectRoot(req.auth!.tenantId, existing.projectId);
      const task = await orchestrator.startTask(req.auth!.tenantId, existing.id, root);
      res.json({ task });
    } catch (err) {
      next(err);
    }
  });

  router.post('/tasks/:id/approve', requireAuth, requireScope('tasks:approve'), async (req, res, next) => {
    try {
      const existing = await store.getTask(req.auth!.tenantId, routeParam(req.params, 'id'));
      if (!existing) throw new NotFoundError('AgentTask');
      const body = ApproveTaskSchema.parse(req.body);
      const root = await resolveProjectRoot(req.auth!.tenantId, existing.projectId);
      const task = await orchestrator.approveAndResume(
        req.auth!.tenantId,
        existing.id,
        body.approvalId,
        req.auth!.userId,
        body.approved,
        body.note,
        root,
      );
      res.json({ task });
    } catch (err) {
      next(err);
    }
  });

  router.post('/tasks/:id/pause', requireAuth, requireScope('tasks:write'), async (req, res, next) => {
    try {
      const task = await orchestrator.pauseTask(req.auth!.tenantId, routeParam(req.params, 'id'));
      res.json({ task });
    } catch (err) {
      next(err);
    }
  });

  router.post('/tasks/:id/resume', requireAuth, requireScope('tasks:write'), async (req, res, next) => {
    try {
      const existing = await store.getTask(req.auth!.tenantId, routeParam(req.params, 'id'));
      if (!existing) throw new NotFoundError('AgentTask');
      const root = await resolveProjectRoot(req.auth!.tenantId, existing.projectId);
      const task = await orchestrator.resumeTask(req.auth!.tenantId, existing.id, root);
      res.json({ task });
    } catch (err) {
      next(err);
    }
  });

  router.post('/tasks/:id/cancel', requireAuth, requireScope('tasks:write'), async (req, res, next) => {
    try {
      const task = await orchestrator.cancelTask(req.auth!.tenantId, routeParam(req.params, 'id'));
      res.json({ task });
    } catch (err) {
      next(err);
    }
  });

  router.post('/tasks/:id/retry', requireAuth, requireScope('tasks:write'), async (req, res, next) => {
    try {
      const existing = await store.getTask(req.auth!.tenantId, routeParam(req.params, 'id'));
      if (!existing) throw new NotFoundError('AgentTask');
      const root = await resolveProjectRoot(req.auth!.tenantId, existing.projectId);
      const task = await orchestrator.retryTask(req.auth!.tenantId, existing.id, root);
      res.json({ task });
    } catch (err) {
      next(err);
    }
  });

  router.get('/tasks/:id/export', requireAuth, requireScope('tasks:read'), async (req, res, next) => {
    try {
      const report = await orchestrator.exportTaskReport(req.auth!.tenantId, routeParam(req.params, 'id'));
      res.json(report);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
