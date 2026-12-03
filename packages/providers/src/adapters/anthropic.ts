import { ProviderError, type ModelCapabilities } from '@codx/shared';
import { fetchWithRetry, parseSseStream } from '../http.js';
import type { GenerateRequest, GenerateResponse, ProviderAdapter, ProviderRequestOptions, ProviderToolCall, StreamChunk } from '../types.js';

const DEFAULT_ANTHROPIC_BASE_URL = 'https://api.anthropic.com/v1';
const ANTHROPIC_VERSION = '2023-06-01';

export class AnthropicAdapter implements ProviderAdapter {
  public readonly provider = 'anthropic' as const;
  public readonly displayName = 'Anthropic Claude';

  async discoverModels(apiKey: string, options: ProviderRequestOptions = {}): Promise<ModelCapabilities[]> {
    if (!apiKey.trim()) {
      throw new ProviderError('anthropic', 'missing_credentials', 'ANTHROPIC_API_KEY is not configured', 401, false);
    }
    const baseUrl = (options.baseUrl ?? DEFAULT_ANTHROPIC_BASE_URL).replace(/\/+$/, '');
    const res = await fetchWithRetry(
      'anthropic',
      `${baseUrl}/models`,
      {
        method: 'GET',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': ANTHROPIC_VERSION,
        },
      },
      options,
    );
    const data = (await res.json()) as {
      data?: Array<{ id: string; display_name?: string }>;
    };
    const now = new Date().toISOString();
    return (data.data ?? []).map((m) => ({
      provider: 'anthropic' as const,
      modelId: m.id,
      displayName: m.display_name ?? m.id,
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
    const systemParts = [
      ...(request.systemPrompt ? [request.systemPrompt] : []),
      ...request.messages.filter((m) => m.role === 'system').map((m) => m.content),
    ];

    const messages = request.messages
      .filter((m) => m.role !== 'system')
      .map((m) => {
        if (m.parts && m.parts.length > 0) {
          return {
            role: m.role === 'assistant' ? 'assistant' : 'user',
            content: m.parts.map((p) => {
              if (p.type === 'image' && p.base64Data && p.mimeType) {
                return {
                  type: 'image',
                  source: { type: 'base64', media_type: p.mimeType, data: p.base64Data },
                };
              }
              return { type: 'text', text: p.text ?? '' };
            }),
          };
        }
        return {
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: m.content,
        };
      });

    const body: Record<string, unknown> = {
      model: request.modelId,
      max_tokens: request.maxOutputTokens ?? 4096,
      messages,
      stream,
    };

    if (systemParts.length > 0) {
      body.system = systemParts.join('\n\n');
    }
    if (request.temperature !== undefined) {
      body.temperature = request.temperature;
    }
    if (request.tools && request.tools.length > 0) {
      body.tools = request.tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: t.parametersSchema,
      }));
    }
    return body;
  }

  async generate(
    request: GenerateRequest,
    apiKey: string,
    options: ProviderRequestOptions = {},
  ): Promise<GenerateResponse> {
    if (!apiKey.trim()) {
      throw new ProviderError('anthropic', 'missing_credentials', 'ANTHROPIC_API_KEY is not configured', 401, false);
    }
    const baseUrl = (options.baseUrl ?? DEFAULT_ANTHROPIC_BASE_URL).replace(/\/+$/, '');
    const res = await fetchWithRetry(
      'anthropic',
      `${baseUrl}/messages`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': ANTHROPIC_VERSION,
        },
        body: JSON.stringify(this.buildBody(request, false)),
      },
      options,
    );

    const data = (await res.json()) as {
      content?: Array<{ type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }>;
      stop_reason?: string;
      usage?: { input_tokens?: number; output_tokens?: number };
    };

    const blocks = data.content ?? [];
    const content = blocks
      .filter((b) => b.type === 'text')
      .map((b) => b.text ?? '')
      .join('');
    const toolCalls: ProviderToolCall[] = blocks
      .filter((b) => b.type === 'tool_use' && b.name)
      .map((b, idx) => ({
        id: b.id ?? `ant_tc_${idx}`,
        name: b.name!,
        arguments: b.input ?? {},
      }));

    const inputTokens = data.usage?.input_tokens ?? 0;
    const outputTokens = data.usage?.output_tokens ?? 0;
    return {
      provider: 'anthropic',
      modelId: request.modelId,
      content,
      toolCalls,
      finishReason: data.stop_reason ?? 'end_turn',
      usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens },
    };
  }

  async *stream(
    request: GenerateRequest,
    apiKey: string,
    options: ProviderRequestOptions = {},
  ): AsyncIterable<StreamChunk> {
    if (!apiKey.trim()) {
      throw new ProviderError('anthropic', 'missing_credentials', 'ANTHROPIC_API_KEY is not configured', 401, false);
    }
    const baseUrl = (options.baseUrl ?? DEFAULT_ANTHROPIC_BASE_URL).replace(/\/+$/, '');
    const res = await fetchWithRetry(
      'anthropic',
      `${baseUrl}/messages`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': ANTHROPIC_VERSION,
        },
        body: JSON.stringify(this.buildBody(request, true)),
      },
      options,
    );

    if (!res.body) {
      throw new ProviderError('anthropic', 'upstream_error', 'Anthropic stream response had no body', 502, false);
    }

    let inputTokens = 0;
    let outputTokens = 0;
    let finishReason = 'end_turn';

    for await (const evt of parseSseStream(res.body)) {
      if (evt.data === '[DONE]') break;
      const payload = JSON.parse(evt.data) as {
        type?: string;
        message?: { usage?: { input_tokens?: number } };
        delta?: { type?: string; text?: string; stop_reason?: string };
        usage?: { output_tokens?: number };
      };
      if (payload.type === 'message_start' && payload.message?.usage?.input_tokens !== undefined) {
        inputTokens = payload.message.usage.input_tokens;
      } else if (payload.type === 'content_block_delta' && payload.delta?.type === 'text_delta' && payload.delta.text) {
        yield { type: 'text_delta', textDelta: payload.delta.text };
      } else if (payload.type === 'message_delta') {
        if (payload.delta?.stop_reason) finishReason = payload.delta.stop_reason;
        if (payload.usage?.output_tokens !== undefined) outputTokens = payload.usage.output_tokens;
        yield {
          type: 'usage',
          usage: { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens },
        };
      }
    }
    yield { type: 'done', finishReason };
  }
}
