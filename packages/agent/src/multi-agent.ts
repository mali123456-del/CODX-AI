import { ForbiddenError, type AgentMode, type PermissionLevel } from '@codx/shared';

export type SpecialistRole =
  | 'planner'
  | 'codebase_analyst'
  | 'researcher'
  | 'frontend_engineer'
  | 'backend_engineer'
  | 'database_engineer'
  | 'coding_engineer'
  | 'debugger'
  | 'testing_engineer'
  | 'security_reviewer'
  | 'documentation_engineer'
  | 'code_reviewer';

export interface SpecialistProfile {
  role: SpecialistRole;
  title: string;
  instructions: string;
  allowedTools: string[];
  maxPermission: PermissionLevel;
  maxIterations: number;
}

const PERMISSION_RANK: Record<PermissionLevel, number> = {
  read: 1,
  write: 2,
  execute: 3,
  network: 3,
  admin: 4,
};

export const SPECIALIST_PROFILES: Record<SpecialistRole, SpecialistProfile> = {
  planner: {
    role: 'planner',
    title: 'Planner',
    instructions: 'Analyze requirements, gather repository context, and emit a validated structured plan.',
    allowedTools: ['inspect_project', 'list_directory', 'search_code', 'read_file'],
    maxPermission: 'read',
    maxIterations: 4,
  },
  codebase_analyst: {
    role: 'codebase_analyst',
    title: 'Codebase Analyst',
    instructions: 'Map architecture, symbols, entry points, and dependencies without modifying files.',
    allowedTools: ['inspect_project', 'list_directory', 'search_code', 'read_file'],
    maxPermission: 'read',
    maxIterations: 6,
  },
  researcher: {
    role: 'researcher',
    title: 'Researcher',
    instructions: 'Gather documentation, knowledge chunks, and codebase evidence.',
    allowedTools: ['search_code', 'read_file'],
    maxPermission: 'read',
    maxIterations: 4,
  },
  frontend_engineer: {
    role: 'frontend_engineer',
    title: 'Frontend Engineer',
    instructions: 'Implement accessible, responsive UI components and client state.',
    allowedTools: ['read_file', 'search_code', 'create_file', 'edit_file', 'run_command'],
    maxPermission: 'execute',
    maxIterations: 8,
  },
  backend_engineer: {
    role: 'backend_engineer',
    title: 'Backend Engineer',
    instructions: 'Implement API endpoints, validation, persistence, and error handling.',
    allowedTools: ['read_file', 'search_code', 'create_file', 'edit_file', 'run_command'],
    maxPermission: 'execute',
    maxIterations: 8,
  },
  database_engineer: {
    role: 'database_engineer',
    title: 'Database Engineer',
    instructions: 'Design migrations, schemas, indexes, and tenant-isolated queries.',
    allowedTools: ['read_file', 'search_code', 'create_file', 'edit_file'],
    maxPermission: 'write',
    maxIterations: 6,
  },
  coding_engineer: {
    role: 'coding_engineer',
    title: 'Coding Engineer',
    instructions: 'Implement scoped code changes and verify behavior.',
    allowedTools: ['read_file', 'list_directory', 'search_code', 'create_file', 'edit_file', 'run_command'],
    maxPermission: 'execute',
    maxIterations: 10,
  },
  debugger: {
    role: 'debugger',
    title: 'Debugger',
    instructions: 'Inspect failures, reproduce errors safely, identify root causes, and fix.',
    allowedTools: ['read_file', 'search_code', 'edit_file', 'run_command'],
    maxPermission: 'execute',
    maxIterations: 8,
  },
  testing_engineer: {
    role: 'testing_engineer',
    title: 'Testing Engineer',
    instructions: 'Write and execute unit, integration, and security tests.',
    allowedTools: ['read_file', 'search_code', 'create_file', 'edit_file', 'run_command'],
    maxPermission: 'execute',
    maxIterations: 8,
  },
  security_reviewer: {
    role: 'security_reviewer',
    title: 'Security Reviewer',
    instructions: 'Audit code for OWASP LLM/ASVS vulnerabilities, secret leaks, and traversal/SSRF risks.',
    allowedTools: ['inspect_project', 'search_code', 'read_file'],
    maxPermission: 'read',
    maxIterations: 5,
  },
  documentation_engineer: {
    role: 'documentation_engineer',
    title: 'Documentation Engineer',
    instructions: 'Update README and technical documentation to match verified implementation.',
    allowedTools: ['read_file', 'search_code', 'create_file', 'edit_file'],
    maxPermission: 'write',
    maxIterations: 5,
  },
  code_reviewer: {
    role: 'code_reviewer',
    title: 'Code Reviewer',
    instructions: 'Review diffs for correctness, duplication, edge cases, and test coverage.',
    allowedTools: ['search_code', 'read_file'],
    maxPermission: 'read',
    maxIterations: 4,
  },
};

export function assertChildPermissionWithinParent(
  parentMode: AgentMode,
  parentMaxPermission: PermissionLevel,
  specialist: SpecialistRole,
): SpecialistProfile {
  const profile = SPECIALIST_PROFILES[specialist];
  const modeCeiling: PermissionLevel = parentMode === 'ask' || parentMode === 'plan' ? 'read' : parentMaxPermission;

  if (PERMISSION_RANK[profile.maxPermission] > PERMISSION_RANK[modeCeiling]) {
    throw new ForbiddenError(
      `Specialist "${specialist}" (${profile.maxPermission}) exceeds parent ceiling (${modeCeiling} in ${parentMode} mode)`,
    );
  }
  return profile;
}

export interface SpecialistResult {
  role: SpecialistRole;
  summary: string;
  touchedFiles: string[];
  status: 'completed' | 'failed';
  error?: string;
}

export function detectFileConflicts(results: SpecialistResult[]): Array<{ filePath: string; agents: SpecialistRole[] }> {
  const owners = new Map<string, SpecialistRole[]>();
  for (const r of results) {
    for (const f of r.touchedFiles) {
      const list = owners.get(f) ?? [];
      list.push(r.role);
      owners.set(f, list);
    }
  }
  const conflicts: Array<{ filePath: string; agents: SpecialistRole[] }> = [];
  for (const [filePath, agents] of owners.entries()) {
    if (agents.length > 1) {
      conflicts.push({ filePath, agents });
    }
  }
  return conflicts;
}

export async function runBoundedParallelSpecialists<T>(
  tasks: Array<{ role: SpecialistRole; run: () => Promise<T> }>,
  maxConcurrency = 3,
): Promise<Array<{ role: SpecialistRole; ok: boolean; value?: T; error?: string }>> {
  const results: Array<{ role: SpecialistRole; ok: boolean; value?: T; error?: string }> = [];
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < tasks.length) {
      const idx = cursor++;
      const task = tasks[idx];
      if (!task) break;
      try {
        const value = await task.run();
        results[idx] = { role: task.role, ok: true, value };
      } catch (err) {
        results[idx] = { role: task.role, ok: false, error: (err as Error).message };
      }
    }
  }

  const workers = Array.from({ length: Math.min(maxConcurrency, tasks.length) }, () => worker());
  await Promise.all(workers);
  return results;
}
