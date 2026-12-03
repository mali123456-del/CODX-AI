import { z } from 'zod';

export const ProviderIdSchema = z.enum([
  'gemini',
  'anthropic',
  'openai',
  'openai_compatible',
  'groq',
  'openrouter',
  'deepseek',
  'mistral',
  'xai',
  'together',
  'fireworks',
  'cerebras',
  'ollama',
  'local_gguf',
]);
/** Providers that are expected to target loopback/LAN endpoints (local runtimes, self-hosted gateways). */
export const LOCAL_NETWORK_PROVIDERS: readonly ProviderId[] = ['ollama', 'openai_compatible', 'local_gguf'];
export type ProviderId = z.infer<typeof ProviderIdSchema>;

export const AgentModeSchema = z.enum(['ask', 'plan', 'agent', 'debug']);
export type AgentMode = z.infer<typeof AgentModeSchema>;

export const TaskStateSchema = z.enum([
  'queued',
  'initializing',
  'analyzing',
  'planning',
  'awaiting_approval',
  'executing',
  'observing',
  'evaluating',
  'paused',
  'retrying',
  'cancelling',
  'completed',
  'failed',
  'cancelled',
]);
export type TaskState = z.infer<typeof TaskStateSchema>;

export const RiskLevelSchema = z.enum(['low', 'medium', 'high', 'critical']);
export type RiskLevel = z.infer<typeof RiskLevelSchema>;

export const PermissionLevelSchema = z.enum(['read', 'write', 'execute', 'network', 'admin']);
export type PermissionLevel = z.infer<typeof PermissionLevelSchema>;

export const PlanStepSchema = z.object({
  stepId: z.string().min(1),
  objective: z.string().min(1),
  description: z.string().min(1),
  requiredContext: z.array(z.string()).default([]),
  requiredTools: z.array(z.string()).default([]),
  dependencies: z.array(z.string()).default([]),
  risk: RiskLevelSchema,
  permissionLevel: PermissionLevelSchema,
  expectedResult: z.string().min(1),
  verificationProcedure: z.string().min(1),
  status: z.enum(['pending', 'in_progress', 'completed', 'failed', 'skipped']).default('pending'),
});
export type PlanStep = z.infer<typeof PlanStepSchema>;

export const StructuredPlanSchema = z.object({
  summary: z.string().min(1),
  assumptions: z.array(z.string()).default([]),
  risks: z.array(z.string()).default([]),
  testsToRun: z.array(z.string()).default([]),
  steps: z.array(PlanStepSchema).min(1),
});
export type StructuredPlan = z.infer<typeof StructuredPlanSchema>;

export const ApiScopeSchema = z.enum([
  'projects:read',
  'projects:write',
  'conversations:read',
  'conversations:write',
  'tasks:read',
  'tasks:write',
  'tasks:approve',
  'files:read',
  'files:write',
  'models:read',
  'models:write',
  'knowledge:read',
  'knowledge:write',
  'usage:read',
  'admin:all',
]);
export type ApiScope = z.infer<typeof ApiScopeSchema>;

export interface ModelCapabilities {
  provider: ProviderId;
  modelId: string;
  displayName: string;
  available: boolean;
  enabled: boolean;
  contextWindow?: number;
  maxOutputTokens?: number;
  supportsTools: boolean;
  supportsStreaming: boolean;
  supportsImages: boolean;
  supportsFiles: boolean;
  supportsStructuredOutput: boolean;
  /**
   * Optional modality/capability flags. `undefined` means "unknown — not reported
   * by discovery" and must be treated as unsupported by routers (never assumed).
   */
  supportsEmbeddings?: boolean;
  supportsImageGeneration?: boolean;
  supportsAudio?: boolean;
  supportsVideo?: boolean;
  /** Model family/grouping when the provider reports it (e.g. Ollama `details.family`). */
  family?: string;
  pricing?: {
    inputPerMillionUsd?: number;
    outputPerMillionUsd?: number;
    verified: boolean;
    note?: string;
  };
  lastVerifiedAt?: string;
  unavailableReason?: string;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd?: number;
}
