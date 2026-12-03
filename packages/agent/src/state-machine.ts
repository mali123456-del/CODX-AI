import { ConflictError, type TaskState } from '@codx/shared';

export const ALLOWED_TRANSITIONS: Record<TaskState, TaskState[]> = {
  queued: ['initializing', 'cancelling', 'cancelled', 'failed'],
  initializing: ['analyzing', 'paused', 'cancelling', 'cancelled', 'failed'],
  analyzing: ['planning', 'observing', 'evaluating', 'completed', 'paused', 'retrying', 'cancelling', 'cancelled', 'failed'],
  planning: ['awaiting_approval', 'executing', 'completed', 'paused', 'retrying', 'cancelling', 'cancelled', 'failed'],
  awaiting_approval: ['executing', 'planning', 'paused', 'cancelling', 'cancelled', 'failed'],
  executing: ['observing', 'awaiting_approval', 'paused', 'retrying', 'cancelling', 'cancelled', 'failed'],
  observing: ['evaluating', 'paused', 'retrying', 'cancelling', 'cancelled', 'failed'],
  evaluating: ['executing', 'planning', 'completed', 'paused', 'retrying', 'cancelling', 'cancelled', 'failed'],
  paused: ['initializing', 'analyzing', 'planning', 'awaiting_approval', 'executing', 'cancelling', 'cancelled'],
  retrying: ['analyzing', 'planning', 'executing', 'failed', 'cancelling', 'cancelled'],
  cancelling: ['cancelled', 'failed'],
  completed: [],
  failed: ['retrying', 'queued'],
  cancelled: [],
};

export function isValidTransition(from: TaskState, to: TaskState): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertValidTransition(from: TaskState, to: TaskState): void {
  if (!isValidTransition(from, to)) {
    throw new ConflictError(`Invalid task state transition: ${from} -> ${to}`);
  }
}

export function isTerminalState(state: TaskState): boolean {
  return state === 'completed' || state === 'failed' || state === 'cancelled';
}
