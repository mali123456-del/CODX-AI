import type { AgentMode } from '@codx/shared';

export type HookPhase =
  | 'before_task'
  | 'before_tool'
  | 'after_tool'
  | 'before_file_modification'
  | 'after_file_modification'
  | 'before_completion'
  | 'on_failure';

export interface HookContext {
  tenantId: string;
  taskId: string;
  mode: AgentMode;
  toolName?: string;
  relativePath?: string;
  metadata?: Record<string, unknown>;
}

export interface HookDecision {
  allow: boolean;
  reason?: string;
}

export type LifecycleHookHandler = (ctx: HookContext) => Promise<HookDecision | void> | HookDecision | void;

export class DeterministicHookRegistry {
  private handlers = new Map<HookPhase, Array<{ name: string; fn: LifecycleHookHandler }>>();

  register(phase: HookPhase, name: string, fn: LifecycleHookHandler): void {
    const list = this.handlers.get(phase) ?? [];
    list.push({ name, fn });
    this.handlers.set(phase, list);
  }

  async run(phase: HookPhase, ctx: HookContext): Promise<{ allowed: boolean; blockedBy?: string; reason?: string }> {
    const list = this.handlers.get(phase) ?? [];
    for (const h of list) {
      const decision = await h.fn(ctx);
      if (decision && decision.allow === false) {
        return { allowed: false, blockedBy: h.name, reason: decision.reason ?? 'Blocked by lifecycle hook' };
      }
    }
    return { allowed: true };
  }
}

export function createDefaultHookRegistry(): DeterministicHookRegistry {
  const registry = new DeterministicHookRegistry();

  registry.register('before_file_modification', 'mode-write-guard', (ctx) => {
    if (ctx.mode === 'ask' || ctx.mode === 'plan') {
      return {
        allow: false,
        reason: `File modifications are forbidden in ${ctx.mode} mode`,
      };
    }
    return { allow: true };
  });

  return registry;
}
