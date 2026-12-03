import { CodebaseIndex, retrieveRelevantContext, scanRepository } from '@codx/codebase';
import { isDeepStrictEqual } from 'node:util';
import type { AgentTaskRecord, CodxStore } from '@codx/db';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  StructuredPlanSchema,
  type PlanStep,
  type StructuredPlan,
  type TaskState,
} from '@codx/shared';
import { createDefaultHookRegistry, type DeterministicHookRegistry } from './hooks.js';
import { assertValidTransition, isTerminalState } from './state-machine.js';
import { assertModeAllowsPermission, createDefaultToolRegistry, type ToolRegistry } from './tools.js';

export interface PlannedAction {
  stepId: string;
  toolName: string;
  input: Record<string, unknown>;
}

export interface PlannerOutput {
  plan: StructuredPlan;
  actions: PlannedAction[];
  summaryNote?: string;
}

export type TaskPlanner = (input: {
  task: AgentTaskRecord;
  projectSummary: {
    fileCount: number;
    languages: Record<string, number>;
    frameworks: string[];
    relevantFiles: string[];
  };
}) => Promise<PlannerOutput>;

export interface OrchestratorConfig {
  store: CodxStore;
  toolRegistry?: ToolRegistry;
  hooks?: DeterministicHookRegistry;
  planner?: TaskPlanner;
}

export class AgentOrchestrator {
  private readonly store: CodxStore;
  private readonly tools: ToolRegistry;
  private readonly hooks: DeterministicHookRegistry;
  private readonly planner: TaskPlanner;

  constructor(config: OrchestratorConfig) {
    this.store = config.store;
    this.tools = config.toolRegistry ?? createDefaultToolRegistry();
    this.hooks = config.hooks ?? createDefaultHookRegistry();
    this.planner = config.planner ?? defaultHeuristicPlanner;
  }

  private async transition(tenantId: string, task: AgentTaskRecord, next: TaskState): Promise<AgentTaskRecord> {
    assertValidTransition(task.state, next);
    const patch: Parameters<CodxStore['updateTask']>[2] = { state: next };
    if (next === 'initializing' && !task.startedAt) {
      patch.startedAt = new Date().toISOString();
    }
    if (isTerminalState(next)) {
      patch.completedAt = new Date().toISOString();
    }
    const updated = await this.store.updateTask(tenantId, task.id, patch);
    if (!updated) throw new NotFoundError('AgentTask');
    return updated;
  }

  async startTask(tenantId: string, taskId: string, projectRoot?: string | null): Promise<AgentTaskRecord> {
    let task = await this.store.getTask(tenantId, taskId);
    if (!task) throw new NotFoundError('AgentTask');

    const hookStart = await this.hooks.run('before_task', {
      tenantId,
      taskId,
      mode: task.mode,
    });
    if (!hookStart.allowed) {
      task = await this.store.updateTask(tenantId, taskId, {
        state: 'failed',
        errorMessage: hookStart.reason ?? 'Blocked by before_task hook',
        completedAt: new Date().toISOString(),
      }) ?? task;
      return task;
    }

    try {
      if (task.state === 'queued') {
        task = await this.transition(tenantId, task, 'initializing');
      }
      if (task.state === 'initializing') {
        task = await this.transition(tenantId, task, 'analyzing');
      }

      let fileCount = 0;
      let languages: Record<string, number> = {};
      let frameworks: string[] = [];
      let relevantFiles: string[] = [];

      if (projectRoot && task.projectId) {
        const scan = await scanRepository(projectRoot);
        fileCount = scan.files.length;
        languages = scan.languages;
        frameworks = scan.frameworks;
        const index = new CodebaseIndex(task.projectId, scan.rootPath);
        await index.indexFiles(scan.files);
        const retrieved = await retrieveRelevantContext({
          rootPath: scan.rootPath,
          index,
          query: task.originalRequest,
          maxFiles: 6,
        });
        relevantFiles = retrieved.map((r) => r.filePath);
      }

      task = await this.transition(tenantId, task, 'planning');
      const planned = await this.planner({
        task,
        projectSummary: { fileCount, languages, frameworks, relevantFiles },
      });

      const validatedPlan = StructuredPlanSchema.parse(planned.plan);
      await this.store.upsertTaskSteps(
        tenantId,
        task.id,
        validatedPlan.steps.map((s, idx) => ({
          stepOrder: idx + 1,
          stepId: s.stepId,
          objective: s.objective,
          status: 'pending',
        })),
      );

      task = (await this.store.updateTask(tenantId, task.id, {
        currentPlan: validatedPlan,
        currentStepId: validatedPlan.steps[0]?.stepId ?? null,
      }))!;

      // Plan mode must NEVER execute mutating actions before approval;
      // any step with write/execute permission or explicit approval requirement pauses in awaiting_approval.
      const requiresApproval =
        task.mode === 'plan' ||
        validatedPlan.steps.some((s) => s.permissionLevel !== 'read' || s.risk !== 'low') ||
        planned.actions.some((a) => this.tools.get(a.toolName)?.requiresApproval);

      if (requiresApproval) {
        const approvalSummary =
          task.mode === 'plan'
            ? `Review generated plan (${validatedPlan.steps.length} steps)`
            : `Approve execution of ${planned.actions.length} planned action(s)`;
        await this.store.createApprovalRequest({
          tenantId,
          taskId: task.id,
          stepId: validatedPlan.steps[0]?.stepId ?? null,
          actionType: task.mode === 'plan' ? 'plan_review' : 'tool_execution',
          riskLevel: validatedPlan.steps.some((s) => s.risk === 'high' || s.risk === 'critical') ? 'high' : 'medium',
          summary: approvalSummary,
          payloadJson: { actions: planned.actions, planSummary: validatedPlan.summary },
        });
        return await this.transition(tenantId, task, 'awaiting_approval');
      }

      return await this.executeActions(tenantId, task, planned.actions, projectRoot);
    } catch (err) {
      await this.hooks.run('on_failure', {
        tenantId,
        taskId,
        mode: task.mode,
        metadata: { error: (err as Error).message },
      });
      return (await this.store.updateTask(tenantId, taskId, {
        state: 'failed',
        errorMessage: (err as Error).message,
        completedAt: new Date().toISOString(),
      }))!;
    }
  }

  async approveAndResume(
    tenantId: string,
    taskId: string,
    approvalId: string,
    userId: string,
    approved: boolean,
    note?: string,
    projectRoot?: string | null,
  ): Promise<AgentTaskRecord> {
    const task = await this.store.getTask(tenantId, taskId);
    if (!task) throw new NotFoundError('AgentTask');
    if (task.state !== 'awaiting_approval') {
      throw new ConflictError(`Task is in state "${task.state}", not awaiting_approval`);
    }

    const decision = await this.store.decideApprovalRequest(tenantId, approvalId, {
      status: approved ? 'approved' : 'rejected',
      decidedBy: userId,
      note,
    });
    if (!decision) throw new NotFoundError('ApprovalRequest');

    await this.store.appendAuditLog({
      tenantId,
      userId,
      action: approved ? 'task.approval.approved' : 'task.approval.rejected',
      resourceType: 'agent_task',
      resourceId: taskId,
      details: { approvalId, note },
    });

    if (!approved) {
      return await this.transition(tenantId, task, 'cancelled');
    }

    if (task.mode === 'plan') {
      // Plan approved: mark plan review complete without mutating files in plan mode
      const completed = await this.store.updateTask(tenantId, task.id, {
        state: 'completed',
        resultSummary: 'Plan approved by user. Switch to Agent mode to execute modifications.',
        completedAt: new Date().toISOString(),
      });
      return completed!;
    }

    const actions = (decision.payloadJson.actions as PlannedAction[] | undefined) ?? [];
    return await this.executeActions(tenantId, task, actions, projectRoot);
  }

  async executeActions(
    tenantId: string,
    task: AgentTaskRecord,
    actions: PlannedAction[],
    projectRoot?: string | null,
  ): Promise<AgentTaskRecord> {
    let current = task;

    // Validate every action before changing task state or creating a checkpoint.
    // A rejected direct call must not leave a task stuck in `executing`.
    for (const action of actions) {
      const tool = this.tools.get(action.toolName);
      if (!tool) throw new ForbiddenError(`Unknown tool requested: ${action.toolName}`);
      assertModeAllowsPermission(current.mode, tool.permission);
      const parsedInput = tool.inputSchema.parse(action.input);
      if (tool.requiresApproval) {
        const approvals = await this.store.listApprovalRequests(tenantId, current.id);
        const exactActionApproved = approvals.some((approval) => {
          if (approval.status !== 'approved') return false;
          const approvedActions = approval.payloadJson.actions;
          if (!Array.isArray(approvedActions)) return false;
          return approvedActions.some((approvedAction) => {
            if (!approvedAction || typeof approvedAction !== 'object') return false;
            const candidate = approvedAction as PlannedAction;
            if (candidate.stepId !== action.stepId || candidate.toolName !== action.toolName) return false;
            try {
              return isDeepStrictEqual(tool.inputSchema.parse(candidate.input), parsedInput);
            } catch {
              return false;
            }
          });
        });
        if (!exactActionApproved) {
          throw new ForbiddenError(`Tool "${tool.name}" requires approval for this exact action and input`);
        }
      }
    }

    if (current.state !== 'executing') {
      current = await this.transition(tenantId, current, 'executing');
    }

    let checkpointId: string | null = null;
    if (current.projectId && actions.some((a) => this.tools.get(a.toolName)?.permission === 'write')) {
      const cp = await this.store.createCheckpoint({
        tenantId,
        projectId: current.projectId,
        taskId: current.id,
        label: `Before task ${current.id}`,
      });
      checkpointId = cp.id;
    }

    const observations: string[] = [];
    let toolCallsUsed = current.toolCallsUsed;

    for (let i = 0; i < actions.length; i++) {
      // Reload task from DB before each step so pause/cancel signals take effect
      const fresh = await this.store.getTask(tenantId, current.id);
      if (!fresh) throw new NotFoundError('AgentTask');
      if (fresh.state === 'paused' || fresh.state === 'cancelling' || fresh.state === 'cancelled') {
        return fresh;
      }

      if (toolCallsUsed >= fresh.maxToolCalls) {
        return (await this.store.updateTask(tenantId, current.id, {
          state: 'failed',
          errorMessage: `Maximum tool call limit (${fresh.maxToolCalls}) exceeded`,
          completedAt: new Date().toISOString(),
        }))!;
      }

      const action = actions[i]!;
      const tool = this.tools.get(action.toolName);
      if (!tool) {
        return (await this.store.updateTask(tenantId, current.id, {
          state: 'failed',
          errorMessage: `Unknown tool requested: ${action.toolName}`,
          completedAt: new Date().toISOString(),
        }))!;
      }

      assertModeAllowsPermission(fresh.mode, tool.permission);

      const idempotencyKey = `${fresh.id}:${action.stepId}:${i}:${action.toolName}`;
      const existingCall = await this.store.findToolCallByIdempotencyKey(tenantId, fresh.id, idempotencyKey);
      if (existingCall && existingCall.status === 'completed') {
        observations.push(`[idempotent reuse] ${action.toolName} already completed`);
        continue;
      }

      const beforeTool = await this.hooks.run('before_tool', {
        tenantId,
        taskId: fresh.id,
        mode: fresh.mode,
        toolName: tool.name,
      });
      if (!beforeTool.allowed) {
        throw new ForbiddenError(beforeTool.reason ?? `Tool ${tool.name} blocked by lifecycle hook`);
      }

      if (tool.permission === 'write') {
        const fileHook = await this.hooks.run('before_file_modification', {
          tenantId,
          taskId: fresh.id,
          mode: fresh.mode,
          toolName: tool.name,
          relativePath: String(action.input.relativePath ?? ''),
        });
        if (!fileHook.allowed) {
          throw new ForbiddenError(fileHook.reason ?? 'File modification blocked by hook');
        }
      }

      const parsedInput = tool.inputSchema.parse(action.input);
      const callRecord = await this.store.createToolCall({
        tenantId,
        taskId: fresh.id,
        stepId: action.stepId,
        toolName: tool.name,
        inputJson: parsedInput as Record<string, unknown>,
        status: 'running',
        idempotencyKey,
      });

      const t0 = Date.now();
      try {
        if (!projectRoot && ['read_file', 'list_directory', 'search_code', 'inspect_project', 'create_file', 'edit_file', 'delete_file', 'run_command', 'restore_checkpoint'].includes(tool.name)) {
          throw new ConflictError(`Tool "${tool.name}" requires a connected project with local/sandbox rootPath`);
        }
        const output = await tool.execute(parsedInput, {
          store: this.store,
          tenantId,
          userId: fresh.userId,
          projectId: fresh.projectId ?? '',
          projectRoot: projectRoot ?? '',
          taskId: fresh.id,
          checkpointId,
          mode: fresh.mode,
        });

        const durationMs = Date.now() - t0;
        await this.store.updateToolCall(tenantId, callRecord.id, {
          status: 'completed',
          outputJson: (output && typeof output === 'object' ? output : { value: output }) as Record<string, unknown>,
          durationMs,
        });
        toolCallsUsed += 1;
        await this.store.updateTask(tenantId, fresh.id, { toolCallsUsed, currentStepId: action.stepId });

        await this.hooks.run('after_tool', {
          tenantId,
          taskId: fresh.id,
          mode: fresh.mode,
          toolName: tool.name,
        });
        if (tool.permission === 'write') {
          await this.hooks.run('after_file_modification', {
            tenantId,
            taskId: fresh.id,
            mode: fresh.mode,
            toolName: tool.name,
            relativePath: String(action.input.relativePath ?? ''),
          });
        }
        observations.push(`${tool.name}: succeeded in ${durationMs}ms`);
      } catch (err) {
        const durationMs = Date.now() - t0;
        const msg = (err as Error).message;
        await this.store.updateToolCall(tenantId, callRecord.id, {
          status: 'failed',
          durationMs,
          errorMessage: msg,
        });
        await this.hooks.run('on_failure', {
          tenantId,
          taskId: fresh.id,
          mode: fresh.mode,
          toolName: tool.name,
          metadata: { error: msg },
        });
        return (await this.store.updateTask(tenantId, fresh.id, {
          state: 'failed',
          toolCallsUsed: toolCallsUsed + 1,
          errorMessage: `Tool ${tool.name} failed: ${msg}`,
          completedAt: new Date().toISOString(),
        }))!;
      }
    }

    current = (await this.store.getTask(tenantId, current.id))!;
    current = await this.transition(tenantId, current, 'observing');
    current = await this.transition(tenantId, current, 'evaluating');

    const beforeComplete = await this.hooks.run('before_completion', {
      tenantId,
      taskId: current.id,
      mode: current.mode,
    });
    if (!beforeComplete.allowed) {
      return (await this.store.updateTask(tenantId, current.id, {
        state: 'failed',
        errorMessage: beforeComplete.reason ?? 'Blocked by before_completion hook',
        completedAt: new Date().toISOString(),
      }))!;
    }

    return (await this.store.updateTask(tenantId, current.id, {
      state: 'completed',
      resultSummary: observations.length > 0 ? observations.join('\n') : 'Analysis completed with no tool actions required.',
      completedAt: new Date().toISOString(),
    }))!;
  }

  async pauseTask(tenantId: string, taskId: string): Promise<AgentTaskRecord> {
    const task = await this.store.getTask(tenantId, taskId);
    if (!task) throw new NotFoundError('AgentTask');
    return await this.transition(tenantId, task, 'paused');
  }

  async resumeTask(tenantId: string, taskId: string, projectRoot?: string | null): Promise<AgentTaskRecord> {
    const task = await this.store.getTask(tenantId, taskId);
    if (!task) throw new NotFoundError('AgentTask');
    if (task.state !== 'paused') {
      throw new ConflictError(`Only paused tasks can be resumed (current state: ${task.state})`);
    }
    if (!task.currentPlan) {
      const next = await this.transition(tenantId, task, 'initializing');
      return await this.startTask(tenantId, next.id, projectRoot);
    }
    const approvals = await this.store.listApprovalRequests(tenantId, task.id);
    if (approvals.some((a) => a.status === 'pending')) {
      return await this.transition(tenantId, task, 'awaiting_approval');
    }
    const approved = approvals.find((a) => a.status === 'approved');
    const actions = (approved?.payloadJson.actions as PlannedAction[] | undefined) ?? [];
    return await this.executeActions(tenantId, task, actions, projectRoot);
  }

  async cancelTask(tenantId: string, taskId: string): Promise<AgentTaskRecord> {
    let task = await this.store.getTask(tenantId, taskId);
    if (!task) throw new NotFoundError('AgentTask');
    if (isTerminalState(task.state)) {
      throw new ConflictError(`Cannot cancel task in terminal state: ${task.state}`);
    }
    task = await this.transition(tenantId, task, 'cancelling');
    return await this.transition(tenantId, task, 'cancelled');
  }

  async retryTask(tenantId: string, taskId: string, projectRoot?: string | null): Promise<AgentTaskRecord> {
    let task = await this.store.getTask(tenantId, taskId);
    if (!task) throw new NotFoundError('AgentTask');
    if (task.state !== 'failed') {
      throw new ConflictError(`Only failed tasks can be retried (current state: ${task.state})`);
    }
    task = await this.transition(tenantId, task, 'retrying');
    task = (await this.store.updateTask(tenantId, task.id, {
      retryCount: task.retryCount + 1,
      errorMessage: null,
      state: 'queued',
    }))!;
    return await this.startTask(tenantId, task.id, projectRoot);
  }

  async exportTaskReport(tenantId: string, taskId: string): Promise<{
    task: AgentTaskRecord;
    steps: Awaited<ReturnType<CodxStore['listTaskSteps']>>;
    toolCalls: Awaited<ReturnType<CodxStore['listToolCalls']>>;
    approvals: Awaited<ReturnType<CodxStore['listApprovalRequests']>>;
    fileChanges: Awaited<ReturnType<CodxStore['listFileChangesForTask']>>;
    markdown: string;
  }> {
    const task = await this.store.getTask(tenantId, taskId);
    if (!task) throw new NotFoundError('AgentTask');
    const [steps, toolCalls, approvals, fileChanges] = await Promise.all([
      this.store.listTaskSteps(tenantId, taskId),
      this.store.listToolCalls(tenantId, taskId),
      this.store.listApprovalRequests(tenantId, taskId),
      this.store.listFileChangesForTask(tenantId, taskId),
    ]);

    const lines: string[] = [
      `# CODX AI Task Report: ${task.id}`,
      `- **Mode:** ${task.mode}`,
      `- **State:** ${task.state}`,
      `- **Request:** ${task.originalRequest}`,
      `- **Created:** ${task.createdAt}`,
      `- **Completed:** ${task.completedAt ?? 'In progress'}`,
      '',
      '## Plan Steps',
      ...steps.map((s) => `- [${s.status}] **${s.stepId}**: ${s.objective}`),
      '',
      '## Tool Calls',
      ...toolCalls.map((t) => `- \`${t.toolName}\` (${t.status}, ${t.durationMs ?? 0}ms)`),
      '',
      '## File Changes',
      ...fileChanges.map((f) => `### ${f.operation.toUpperCase()} \`${f.relativePath}\`\n\`\`\`diff\n${f.unifiedDiff}\n\`\`\``),
    ];

    return {
      task,
      steps,
      toolCalls,
      approvals,
      fileChanges,
      markdown: lines.join('\n'),
    };
  }
}

export const defaultHeuristicPlanner: TaskPlanner = async ({ task, projectSummary }) => {
  const steps: PlanStep[] = [
    {
      stepId: 'step-1',
      objective: 'Inspect project structure and relevant source files',
      description: `Scan workspace (${projectSummary.fileCount} files detected) for context related to: ${task.originalRequest}`,
      requiredContext: projectSummary.relevantFiles,
      requiredTools: projectSummary.fileCount > 0 ? ['inspect_project'] : [],
      dependencies: [],
      risk: 'low',
      permissionLevel: 'read',
      expectedResult: 'Verified repository structure and relevant files identified',
      verificationProcedure: 'Confirm non-empty file inventory or explicit project absence',
      status: 'pending',
    },
  ];

  const actions: PlannedAction[] = [];
  if (task.projectId && projectSummary.fileCount > 0) {
    actions.push({ stepId: 'step-1', toolName: 'inspect_project', input: {} });
  }

  if (task.mode === 'agent' || task.mode === 'debug') {
    steps.push({
      stepId: 'step-2',
      objective:
        task.mode === 'debug'
          ? 'Search codebase for error symbols and diagnostic context'
          : 'Review target context before applying changes',
      description: 'Search relevant symbols and inspect candidate files',
      requiredContext: projectSummary.relevantFiles,
      requiredTools: ['search_code'],
      dependencies: ['step-1'],
      risk: 'low',
      permissionLevel: 'read',
      expectedResult: 'Candidate symbols and files located',
      verificationProcedure: 'Confirm search results reflect actual repository contents',
      status: 'pending',
    });
  }

  return {
    plan: {
      summary: `${task.mode.toUpperCase()} plan for: ${task.originalRequest}`,
      assumptions: [
        projectSummary.fileCount > 0
          ? `Connected project contains ${projectSummary.fileCount} non-sensitive files`
          : 'No local project files connected or project is empty',
      ],
      risks: task.mode === 'ask' ? [] : ['Mutations require explicit approval before execution'],
      testsToRun: [],
      steps,
    },
    actions,
  };
};
