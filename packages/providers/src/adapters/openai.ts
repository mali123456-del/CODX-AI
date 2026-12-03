import { ProviderError, type ModelCapabilities, type ProviderId } from '@codx/shared';
import { fetchWithRetry, parseSseStream } from '../http.js';
import type { GenerateRequest, GenerateResponse, ProviderAdapter, ProviderRequestOptions, ProviderToolCall, StreamChunk } from '../types.js';

const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
type OpenAICompatibleProviderId = Extract<ProviderId, 'openai' | 'openai_compatible' | 'groq' | 'openrouter' | 'deepseek' | 'mistral' | 'xai' | 'together' | 'fireworks' | 'cerebras'>;

export class OpenAIAdapter implements ProviderAdapter {
  public readonly provider: OpenAICompatibleProviderId;
  public readonly displayName: string;
  private readonly defaultBaseUrl: string;

  constructor(options: { provider?: OpenAICompatibleProviderId; displayName?: string; defaultBaseUrl?: string } = {}) {
    this.provider = options.provider ?? 'openai';
    this.displayName = options.displayName ?? 'OpenAI';
    this.defaultBaseUrl = options.defaultBaseUrl ?? DEFAULT_OPENAI_BASE_URL;
  }

  async discoverModels(apiKey: string, options: ProviderRequestOptions = {}): Promise<ModelCapabilities[]> {
    if (!apiKey.trim()) {
      throw new ProviderError(this.provider, 'missing_credentials', 'OPENAI_API_KEY is not configured', 401, false);
    }
    const baseUrl = (options.baseUrl ?? this.defaultBaseUrl).replace(/\/+$/, '');
    const res = await fetchWithRetry(
      this.provider,
      `${baseUrl}/models`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${apiKey}` },
      },
      options,
    );
    const data = (await res.json()) as {
      data?: Array<{ id: string; owned_by?: string }>;
    };
    const now = new Date().toISOString();
    return (data.data ?? []).map((m) => ({
      provider: this.provider,
      modelId: m.id,
      displayName: m.id,
      available: true,
      enabled: true,
      supportsTools: true,
      supportsStreaming: true,
      supportsImages: true,
      supportsFiles: true,
      supportsStructuredOutput: true,
      lastVerifiedAt: now,
    }));
  }

  private buildBody(request: GenerateRequest, stream: boolean): Record<string, unknown> {
    const messages: Array<Record<string, unknown>> = [];
    if (request.systemPrompt) {
      messages.push({ role: 'system', content: request.systemPrompt });
    }
    for (const m of request.messages) {
      if (m.parts && m.parts.length > 0) {
        messages.push({
          role: m.role,
          content: m.parts.map((p) => {
            if (p.type === 'image' && p.base64Data && p.mimeType) {
              return {
                type: 'image_url',
                image_url: { url: `data:${p.mimeType};base64,${p.base64Data}` },
              };
            }
            return { type: 'text', text: p.text ?? '' };
          }),
        });
      } else {
        messages.push({ role: m.role, content: m.content });
      }
    }

    const body: Record<string, unknown> = {
      model: request.modelId,
      messages,
      stream,
    };
    if (stream) {
      body.stream_options = { include_usage: true };
    }
    if (request.maxOutputTokens !== undefined) {
      body.max_tokens = request.maxOutputTokens;
    }
    if (request.temperature !== undefined) {
      body.temperature = request.temperature;
    }
    if (request.tools && request.tools.length > 0) {
      body.tools = request.tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parametersSchema,
        },
      }));
    }
    if (request.jsonSchema) {
      body.response_format = {
        type: 'json_schema',
        json_schema: { name: 'codx_structured_output', schema: request.jsonSchema, strict: true },
      };
    }
    return body;
  }

  async generate(
    request: GenerateRequest,
    apiKey: string,
    options: ProviderRequestOptions = {},
  ): Promise<GenerateResponse> {
    if (!apiKey.trim()) {
      throw new ProviderError(this.provider, 'missing_credentials', 'OPENAI_API_KEY is not configured', 401, false);
    }
    const baseUrl = (options.baseUrl ?? this.defaultBaseUrl).replace(/\/+$/, '');
    const res = await fetchWithRetry(
      this.provider,
      `${baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(this.buildBody(request, false)),
      },
      options,
    );

    const data = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }>;
        };
        finish_reason?: string;
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };

    const choice = data.choices?.[0];
    const toolCalls: ProviderToolCall[] = (choice?.message?.tool_calls ?? []).map((tc) => ({
      id: tc.id,
      name: tc.function.name,
      arguments: JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>,
    }));

    const inputTokens = data.usage?.prompt_tokens ?? 0;
    const outputTokens = data.usage?.completion_tokens ?? 0;
    return {
      provider: this.provider,
      modelId: request.modelId,
      content: choice?.message?.content ?? '',
      toolCalls,
      finishReason: choice?.finish_reason ?? 'stop',
      usage: {
        inputTokens,
        outputTokens,
        totalTokens: data.usage?.total_tokens ?? inputTokens + outputTokens,
      },
    };
  }

  async *stream(
    request: GenerateRequest,
    apiKey: string,
    options: ProviderRequestOptions = {},
  ): AsyncIterable<StreamChunk> {
    if (!apiKey.trim()) {
      throw new ProviderError(this.provider, 'missing_credentials', 'OPENAI_API_KEY is not configured', 401, false);
    }
    const baseUrl = (options.baseUrl ?? this.defaultBaseUrl).replace(/\/+$/, '');
    const res = await fetchWithRetry(
      this.provider,
      `${baseUrl}/chat/completions`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(this.buildBody(request, true)),
      },
      options,
    );

    if (!res.body) {
      throw new ProviderError(this.provider, 'upstream_error', 'OpenAI stream response had no body', 502, false);
    }

    let finishReason = 'stop';
    for await (const evt of parseSseStream(res.body)) {
      if (evt.data === '[DONE]') break;
      const chunk = JSON.parse(evt.data) as {
        choices?: Array<{ delta?: { content?: string }; finish_reason?: string | null }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      };
      const choice = chunk.choices?.[0];
      if (choice?.delta?.content) {
        yield { type: 'text_delta', textDelta: choice.delta.content };
      }
      if (choice?.finish_reason) {
        finishReason = choice.finish_reason;
      }
      if (chunk.usage) {
        const inputTokens = chunk.usage.prompt_tokens ?? 0;
        const outputTokens = chunk.usage.completion_tokens ?? 0;
        yield {
          type: 'usage',
          usage: {
            inputTokens,
            outputTokens,
            totalTokens: chunk.usage.total_tokens ?? inputTokens + outputTokens,
          },
        };
      }
    }
    yield { type: 'done', finishReason };
  }
}
