import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { scanRepository, searchCodebase } from '@codx/codebase';
import type { CodxStore } from '@codx/db';
import {
  ForbiddenError,
  SecurityViolationError,
  assertSafeExistingPath,
  normalizePosix,
  type AgentMode,
  type PermissionLevel,
  type RiskLevel,
} from '@codx/shared';
import { applySafeFileChange, restoreCheckpointSafe } from './file-ops.js';

const execFileAsync = promisify(execFile);

export interface ToolExecutionContext {
  store: CodxStore;
  tenantId: string;
  userId: string;
  projectId: string;
  projectRoot: string;
  taskId: string;
  checkpointId?: string | null;
  mode: AgentMode;
}

export interface ToolDefinition<TInput = any, TOutput = any> {
  name: string;
  description: string;
  inputSchema: z.ZodType<TInput>;
  jsonSchema: Record<string, unknown>;
  permission: PermissionLevel;
  risk: RiskLevel;
  timeoutMs: number;
  requiresApproval: boolean;
  execute: (input: TInput, ctx: ToolExecutionContext) => Promise<TOutput>;
}

const ALLOWED_EXECUTABLES = new Set(['npm', 'git']);
const ALLOWED_NPM_ARGUMENTS = new Set([
  JSON.stringify(['test']),
  JSON.stringify(['run', 'test:unit']),
  JSON.stringify(['run', 'test:integration']),
  JSON.stringify(['run', 'typecheck']),
  JSON.stringify(['run', 'build']),
  JSON.stringify(['run', 'lint']),
]);
const ALLOWED_GIT_ARGUMENTS = new Set([
  JSON.stringify(['status', '--short']),
  JSON.stringify(['diff', '--stat']),
  JSON.stringify(['diff', '--name-only']),
]);

export function assertModeAllowsPermission(mode: AgentMode, permission: PermissionLevel): void {
  if (mode === 'ask' && permission !== 'read') {
    throw new ForbiddenError(`Ask mode is strictly read-only; tool permission "${permission}" is denied`);
  }
  if (mode === 'plan' && permission !== 'read') {
    throw new ForbiddenError(`Plan mode does not permit "${permission}" execution before approval`);
  }
}

export function validateStructuredCommand(command: string, args: string[]): void {
  const base = path.basename(command).replace(/\.(exe|cmd|bat)$/i, '').toLowerCase();
  if (!ALLOWED_EXECUTABLES.has(base)) {
    throw new SecurityViolationError(
      'COMMAND_NOT_ALLOWED',
      `Executable "${command}" is not in the safe allowlist (${Array.from(ALLOWED_EXECUTABLES).join(', ')})`,
    );
  }
  const joined = [command, ...args].join(' ');
  if (/[;&|`$<>]/.test(joined)) {
    throw new SecurityViolationError('SHELL_METACHAR_BLOCKED', 'Shell metacharacters are forbidden in command arguments');
  }
  if (base === 'npm' && !ALLOWED_NPM_ARGUMENTS.has(JSON.stringify(args))) {
    throw new SecurityViolationError('COMMAND_ARGUMENTS_NOT_ALLOWED', 'Only the approved project test, build, typecheck, and lint scripts may run');
  }
  if (base === 'git' && !ALLOWED_GIT_ARGUMENTS.has(JSON.stringify(args))) {
    throw new SecurityViolationError('GIT_COMMAND_NOT_ALLOWED', 'Only read-only status and diff summaries are allowed');
  }
}

export class ToolRegistry {
  private tools = new Map<string, ToolDefinition>();

  register<TInput, TOutput>(tool: ToolDefinition<TInput, TOutput>): void {
    this.tools.set(tool.name, tool);
  }

  get(name: string): ToolDefinition | undefined {
    return this.tools.get(name);
  }

  list(): ToolDefinition[] {
    return Array.from(this.tools.values());
  }
}

export function createDefaultToolRegistry(): ToolRegistry {
  const registry = new ToolRegistry();

  registry.register({
    name: 'read_file',
    description: 'Read a file inside the project workspace',
    inputSchema: z.object({ relativePath: z.string().min(1), startLine: z.number().int().positive().optional(), endLine: z.number().int().positive().optional() }),
    jsonSchema: {
      type: 'object',
      properties: {
        relativePath: { type: 'string' },
        startLine: { type: 'integer' },
        endLine: { type: 'integer' },
      },
      required: ['relativePath'],
    },
    permission: 'read',
    risk: 'low',
    timeoutMs: 5000,
    requiresApproval: false,
    async execute(input, ctx) {
      const safePath = await assertSafeExistingPath(ctx.projectRoot, input.relativePath);
      const raw = await fs.readFile(safePath, 'utf8');
      const lines = raw.split(/\r?\n/);
      const start = (input.startLine ?? 1) - 1;
      const end = input.endLine ?? lines.length;
      return {
        relativePath: normalizePosix(input.relativePath),
        totalLines: lines.length,
        content: lines.slice(start, end).join('\n'),
      };
    },
  });

  registry.register({
    name: 'list_directory',
    description: 'List files and folders inside the project workspace',
    inputSchema: z.object({ relativePath: z.string().default('.') }),
    jsonSchema: {
      type: 'object',
      properties: { relativePath: { type: 'string' } },
    },
    permission: 'read',
    risk: 'low',
    timeoutMs: 5000,
    requiresApproval: false,
    async execute(input, ctx) {
      const relativePath = input.relativePath ?? '.';
      const rel = relativePath === '.' ? '.' : normalizePosix(relativePath);
      const safeDir =
        rel === '.' ? await fs.realpath(ctx.projectRoot) : await assertSafeExistingPath(ctx.projectRoot, rel);
      const entries = await fs.readdir(safeDir, { withFileTypes: true });
      return {
        relativePath: rel,
        entries: entries
          .filter((e) => !['node_modules', '.git'].includes(e.name) && !e.name.startsWith('.env'))
          .map((e) => ({ name: e.name, type: e.isDirectory() ? 'dir' : 'file' })),
      };
    },
  });

  registry.register({
    name: 'search_code',
    description: 'Search project source code safely excluding secrets',
    inputSchema: z.object({ query: z.string().min(1), regex: z.boolean().optional(), maxResults: z.number().int().max(100).optional() }),
    jsonSchema: {
      type: 'object',
      properties: { query: { type: 'string' }, regex: { type: 'boolean' }, maxResults: { type: 'integer' } },
      required: ['query'],
    },
    permission: 'read',
    risk: 'low',
    timeoutMs: 10000,
    requiresApproval: false,
    async execute(input, ctx) {
      const matches = await searchCodebase(ctx.projectRoot, input.query, {
        regex: input.regex,
        maxResults: input.maxResults ?? 30,
      });
      return { count: matches.length, matches };
    },
  });

  registry.register({
    name: 'inspect_project',
    description: 'Scan repository structure, languages, frameworks, entry points, and scripts',
    inputSchema: z.object({}),
    jsonSchema: { type: 'object', properties: {} },
    permission: 'read',
    risk: 'low',
    timeoutMs: 10000,
    requiresApproval: false,
    async execute(_input, ctx) {
      const scan = await scanRepository(ctx.projectRoot);
      return {
        fileCount: scan.files.length,
        languages: scan.languages,
        frameworks: scan.frameworks,
        entryPoints: scan.entryPoints,
        buildScripts: scan.buildScripts,
        excludedSensitiveCount: scan.excludedSensitiveCount,
      };
    },
  });

  registry.register({
    name: 'create_file',
    description: 'Create a new file inside the project workspace',
    inputSchema: z.object({ relativePath: z.string().min(1), content: z.string() }),
    jsonSchema: {
      type: 'object',
      properties: { relativePath: { type: 'string' }, content: { type: 'string' } },
      required: ['relativePath', 'content'],
    },
    permission: 'write',
    risk: 'medium',
    timeoutMs: 5000,
    requiresApproval: true,
    async execute(input, ctx) {
      return await applySafeFileChange({
        store: ctx.store,
        tenantId: ctx.tenantId,
        projectId: ctx.projectId,
        projectRoot: ctx.projectRoot,
        taskId: ctx.taskId,
        checkpointId: ctx.checkpointId,
        relativePath: input.relativePath,
        operation: 'create',
        newContent: input.content,
      });
    },
  });

  registry.register({
    name: 'edit_file',
    description: 'Edit an existing file inside the project workspace and record a unified diff',
    inputSchema: z.object({
      relativePath: z.string().min(1),
      newContent: z.string(),
      expectedBeforeHash: z.string().optional(),
    }),
    jsonSchema: {
      type: 'object',
      properties: {
        relativePath: { type: 'string' },
        newContent: { type: 'string' },
        expectedBeforeHash: { type: 'string' },
      },
      required: ['relativePath', 'newContent'],
    },
    permission: 'write',
    risk: 'medium',
    timeoutMs: 5000,
    requiresApproval: true,
    async execute(input, ctx) {
      return await applySafeFileChange({
        store: ctx.store,
        tenantId: ctx.tenantId,
        projectId: ctx.projectId,
        projectRoot: ctx.projectRoot,
        taskId: ctx.taskId,
        checkpointId: ctx.checkpointId,
        relativePath: input.relativePath,
        operation: 'edit',
        newContent: input.newContent,
        expectedBeforeHash: input.expectedBeforeHash,
      });
    },
  });

  registry.register({
    name: 'delete_file',
    description: 'Delete a file inside the project workspace with checkpoint backup',
    inputSchema: z.object({ relativePath: z.string().min(1) }),
    jsonSchema: {
      type: 'object',
      properties: { relativePath: { type: 'string' } },
      required: ['relativePath'],
    },
    permission: 'write',
    risk: 'high',
    timeoutMs: 5000,
    requiresApproval: true,
    async execute(input, ctx) {
      return await applySafeFileChange({
        store: ctx.store,
        tenantId: ctx.tenantId,
        projectId: ctx.projectId,
        projectRoot: ctx.projectRoot,
        taskId: ctx.taskId,
        checkpointId: ctx.checkpointId,
        relativePath: input.relativePath,
        operation: 'delete',
      });
    },
  });

  registry.register({
    name: 'run_command',
    description: 'Run an allowlisted command with structured arguments inside project root',
    inputSchema: z.object({ command: z.string().min(1), args: z.array(z.string()).default([]) }),
    jsonSchema: {
      type: 'object',
      properties: {
        command: { type: 'string' },
        args: { type: 'array', items: { type: 'string' } },
      },
      required: ['command'],
    },
    permission: 'execute',
    risk: 'high',
    timeoutMs: 30000,
    requiresApproval: true,
    async execute(input, ctx) {
      const args = input.args ?? [];
      validateStructuredCommand(input.command, args);
      const safeEnv: Record<string, string> = {
        PATH: process.env.PATH ?? '',
        SystemRoot: process.env.SystemRoot ?? '',
        NODE_ENV: 'test',
      };
      const start = Date.now();
      try {
        const { stdout, stderr } = await execFileAsync(input.command, args, {
          cwd: ctx.projectRoot,
          env: safeEnv,
          timeout: 30_000,
          maxBuffer: 2 * 1024 * 1024,
          windowsHide: true,
        });
        return { exitCode: 0, stdout, stderr, durationMs: Date.now() - start };
      } catch (err) {
        const execErr = err as { code?: number; stdout?: string; stderr?: string; message?: string };
        return {
          exitCode: typeof execErr.code === 'number' ? execErr.code : 1,
          stdout: execErr.stdout ?? '',
          stderr: execErr.stderr ?? execErr.message ?? 'Command failed',
          durationMs: Date.now() - start,
        };
      }
    },
  });

  registry.register({
    name: 'restore_checkpoint',
    description: 'Restore files from a saved checkpoint without overwriting unrelated user edits',
    inputSchema: z.object({ checkpointId: z.string().min(1), force: z.boolean().optional() }),
    jsonSchema: {
      type: 'object',
      properties: { checkpointId: { type: 'string' }, force: { type: 'boolean' } },
      required: ['checkpointId'],
    },
    permission: 'write',
    risk: 'high',
    timeoutMs: 10000,
    requiresApproval: true,
    async execute(input, ctx) {
      return await restoreCheckpointSafe({
        store: ctx.store,
        tenantId: ctx.tenantId,
        projectRoot: ctx.projectRoot,
        checkpointId: input.checkpointId,
        force: input.force,
      });
    },
  });

  return registry;
}
