import type { ModelCapabilities, ProviderId, TokenUsage } from '@codx/shared';

export interface ProviderToolDefinition {
  name: string;
  description: string;
  parametersSchema: Record<string, unknown>;
}

export interface ProviderToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ProviderMessagePart {
  type: 'text' | 'image';
  text?: string;
  mimeType?: string;
  base64Data?: string;
}

export interface ProviderChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  parts?: ProviderMessagePart[];
  toolCallId?: string;
  toolName?: string;
}

export interface GenerateRequest {
  modelId: string;
  messages: ProviderChatMessage[];
  systemPrompt?: string;
  tools?: ProviderToolDefinition[];
  maxOutputTokens?: number;
  temperature?: number;
  jsonSchema?: Record<string, unknown>;
}

export interface GenerateResponse {
  provider: ProviderId;
  modelId: string;
  content: string;
  toolCalls: ProviderToolCall[];
  finishReason: string;
  usage: TokenUsage;
}

export interface StreamChunk {
  type: 'text_delta' | 'tool_call' | 'usage' | 'done';
  textDelta?: string;
  toolCall?: ProviderToolCall;
  usage?: TokenUsage;
  finishReason?: string;
}

export interface ProviderRequestOptions {
  baseUrl?: string | null;
  timeoutMs?: number;
  maxRetries?: number;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

export interface ProviderAdapter {
  readonly provider: ProviderId;
  readonly displayName: string;
  discoverModels(apiKey: string, options?: ProviderRequestOptions): Promise<ModelCapabilities[]>;
  generate(request: GenerateRequest, apiKey: string, options?: ProviderRequestOptions): Promise<GenerateResponse>;
  stream(request: GenerateRequest, apiKey: string, options?: ProviderRequestOptions): AsyncIterable<StreamChunk>;
}
