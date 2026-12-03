import { ProviderError, type ModelCapabilities, type ProviderId, type TokenUsage } from '@codx/shared';
import { AnthropicAdapter } from './adapters/anthropic.js';
import { GeminiAdapter } from './adapters/gemini.js';
import { OpenAIAdapter } from './adapters/openai.js';
import type { ProviderAdapter } from './types.js';

const ADAPTERS: Partial<Record<ProviderId, ProviderAdapter>> = {
  gemini: new GeminiAdapter(),
  anthropic: new AnthropicAdapter(),
  openai: new OpenAIAdapter(),
  openai_compatible: new OpenAIAdapter({ provider: 'openai_compatible', displayName: 'OpenAI-compatible gateway' }),
  groq: new OpenAIAdapter({ provider: 'groq', displayName: 'Groq', defaultBaseUrl: 'https://api.groq.com/openai/v1' }),
  openrouter: new OpenAIAdapter({ provider: 'openrouter', displayName: 'OpenRouter', defaultBaseUrl: 'https://openrouter.ai/api/v1' }),
  deepseek: new OpenAIAdapter({ provider: 'deepseek', displayName: 'DeepSeek', defaultBaseUrl: 'https://api.deepseek.com' }),
  mistral: new OpenAIAdapter({ provider: 'mistral', displayName: 'Mistral AI', defaultBaseUrl: 'https://api.mistral.ai/openai/v1' }),
  xai: new OpenAIAdapter({ provider: 'xai', displayName: 'xAI', defaultBaseUrl: 'https://api.x.ai/v1' }),
  together: new OpenAIAdapter({ provider: 'together', displayName: 'Together AI', defaultBaseUrl: 'https://api.together.ai/v1' }),
  fireworks: new OpenAIAdapter({ provider: 'fireworks', displayName: 'Fireworks AI', defaultBaseUrl: 'https://api.fireworks.ai/inference/v1' }),
  cerebras: new OpenAIAdapter({ provider: 'cerebras', displayName: 'Cerebras', defaultBaseUrl: 'https://api.cerebras.ai/v1' }),
};

export function getProviderAdapter(provider: ProviderId): ProviderAdapter {
  if (provider === 'local_gguf' || provider === 'ollama') {
    throw new ProviderError(
      provider,
      'model_unavailable',
      `${provider} inference requires a verified runtime adapter; it is not enabled in this build`,
      400,
      false,
    );
  }
  const adapter = ADAPTERS[provider];
  if (!adapter) throw new ProviderError(provider, 'model_unavailable', `No adapter is registered for ${provider}`, 400, false);
  return adapter;
}

export function assertModelSelectable(
  models: ModelCapabilities[],
  provider: ProviderId,
  modelId: string,
): ModelCapabilities {
  const match = models.find((m) => m.provider === provider && m.modelId === modelId);
  if (!match) {
    throw new ProviderError(
      provider,
      'model_unavailable',
      `Model "${modelId}" on provider "${provider}" is not in the verified registry. Select a verified model or run model discovery.`,
      400,
      false,
    );
  }
  if (!match.available) {
    throw new ProviderError(
      provider,
      'model_unavailable',
      `Model "${modelId}" is currently unavailable (${match.unavailableReason ?? 'not available'}). Silent substitution is disabled.`,
      400,
      false,
    );
  }
  if (!match.enabled) {
    throw new ProviderError(
      provider,
      'model_unavailable',
      `Model "${modelId}" is disabled in tenant settings.`,
      403,
      false,
    );
  }
  return match;
}

export function estimateUsageCost(
  usage: TokenUsage,
  capabilities?: ModelCapabilities,
): number | undefined {
  if (!capabilities?.pricing?.verified) {
    return undefined;
  }
  const inRate = capabilities.pricing.inputPerMillionUsd ?? 0;
  const outRate = capabilities.pricing.outputPerMillionUsd ?? 0;
  return Number(((usage.inputTokens * inRate + usage.outputTokens * outRate) / 1_000_000).toFixed(6));
}

export function assertWithinBudget(params: {
  dailyCostUsd: number;
  monthlyCostUsd: number;
  dailyBudgetUsd: number | null;
  monthlyBudgetUsd: number | null;
  requestChars: number;
  maxRequestChars?: number;
}): void {
  const maxChars = params.maxRequestChars ?? 400_000;
  if (params.requestChars > maxChars) {
    throw new ProviderError(
      'openai',
      'invalid_request',
      `Request size (${params.requestChars} chars) exceeds maximum allowed (${maxChars} chars)`,
      400,
      false,
    );
  }
  if (params.dailyBudgetUsd !== null && params.dailyCostUsd >= params.dailyBudgetUsd) {
    throw new ProviderError(
      'openai',
      'quota_exceeded',
      `Daily workspace budget ($${params.dailyBudgetUsd.toFixed(2)}) reached`,
      429,
      false,
    );
  }
  if (params.monthlyBudgetUsd !== null && params.monthlyCostUsd >= params.monthlyBudgetUsd) {
    throw new ProviderError(
      'openai',
      'quota_exceeded',
      `Monthly workspace budget ($${params.monthlyBudgetUsd.toFixed(2)}) reached`,
      429,
      false,
    );
  }
}
