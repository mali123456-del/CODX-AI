import { ProviderError, type ModelCapabilities } from '@codx/shared';
import { fetchWithRetry, parseSseStream } from '../http.js';
import type { GenerateRequest, GenerateResponse, ProviderAdapter, ProviderRequestOptions, ProviderToolCall, StreamChunk } from '../types.js';

const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

export class GeminiAdapter implements ProviderAdapter {
  public readonly provider = 'gemini' as const;
  public readonly displayName = 'Google Gemini';

  async discoverModels(apiKey: string, options: ProviderRequestOptions = {}): Promise<ModelCapabilities[]> {
    if (!apiKey.trim()) {
      throw new ProviderError('gemini', 'missing_credentials', 'GEMINI_API_KEY is not configured', 401, false);
    }
    const baseUrl = (options.baseUrl ?? DEFAULT_GEMINI_BASE_URL).replace(/\/+$/, '');
    const res = await fetchWithRetry(
      'gemini',
      `${baseUrl}/models`,
      {
        method: 'GET',
        headers: { 'x-goog-api-key': apiKey },
      },
      options,
    );
    const data = (await res.json()) as {
      models?: Array<{
        name: string;
        displayName?: string;
        inputTokenLimit?: number;
        outputTokenLimit?: number;
        supportedGenerationMethods?: string[];
      }>;
    };

    const now = new Date().toISOString();
    return (data.models ?? [])
      .filter((m) => (m.supportedGenerationMethods ?? []).includes('generateContent'))
      .map((m) => {
        const modelId = m.name.replace(/^models\//, '');
        return {
          provider: 'gemini' as const,
          modelId,
          displayName: m.displayName ?? modelId,
          available: true,
          enabled: true,
          contextWindow: m.inputTokenLimit,
          maxOutputTokens: m.outputTokenLimit,
          supportsTools: true,
          supportsStreaming: (m.supportedGenerationMethods ?? []).includes('streamGenerateContent'),
          supportsImages: true,
          supportsFiles: true,
          supportsStructuredOutput: true,
          lastVerifiedAt: now,
        };
      });
  }

  private buildBody(request: GenerateRequest): Record<string, unknown> {
    const contents = request.messages
      .filter((m) => m.role !== 'system')
      .map((m) => {
        const parts: Array<Record<string, unknown>> = [];
        if (m.parts && m.parts.length > 0) {
          for (const p of m.parts) {
            if (p.type === 'text' && p.text) {
              parts.push({ text: p.text });
            } else if (p.type === 'image' && p.base64Data && p.mimeType) {
              parts.push({ inlineData: { mimeType: p.mimeType, data: p.base64Data } });
            }
          }
        } else {
          parts.push({ text: m.content });
        }
        return {
          role: m.role === 'assistant' ? 'model' : 'user',
          parts,
        };
      });

    const systemParts = [
      ...(request.systemPrompt ? [request.systemPrompt] : []),
      ...request.messages.filter((m) => m.role === 'system').map((m) => m.content),
    ];

    const body: Record<string, unknown> = {
      contents,
      generationConfig: {
        ...(request.maxOutputTokens !== undefined ? { maxOutputTokens: request.maxOutputTokens } : {}),
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
        ...(request.jsonSchema
          ? { responseMimeType: 'application/json', responseSchema: request.jsonSchema }
          : {}),
      },
    };

    if (systemParts.length > 0) {
      body.systemInstruction = { parts: [{ text: systemParts.join('\n\n') }] };
    }

    if (request.tools && request.tools.length > 0) {
      body.tools = [
        {
          functionDeclarations: request.tools.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: t.parametersSchema,
          })),
        },
      ];
    }

    return body;
  }

  async generate(
    request: GenerateRequest,
    apiKey: string,
    options: ProviderRequestOptions = {},
  ): Promise<GenerateResponse> {
    if (!apiKey.trim()) {
      throw new ProviderError('gemini', 'missing_credentials', 'GEMINI_API_KEY is not configured', 401, false);
    }
    const baseUrl = (options.baseUrl ?? DEFAULT_GEMINI_BASE_URL).replace(/\/+$/, '');
    const res = await fetchWithRetry(
      'gemini',
      `${baseUrl}/models/${encodeURIComponent(request.modelId)}:generateContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(this.buildBody(request)),
      },
      options,
    );

    const payload = (await res.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{
            text?: string;
            functionCall?: { name: string; args?: Record<string, unknown> };
          }>;
        };
        finishReason?: string;
      }>;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        totalTokenCount?: number;
      };
    };

    const candidate = payload.candidates?.[0];
    const parts = candidate?.content?.parts ?? [];
    const content = parts.map((p) => p.text ?? '').join('');
    const toolCalls: ProviderToolCall[] = parts
      .filter((p) => p.functionCall)
      .map((p, idx) => ({
        id: `gem_tc_${idx}`,
        name: p.functionCall!.name,
        arguments: p.functionCall!.args ?? {},
      }));

    const inputTokens = payload.usageMetadata?.promptTokenCount ?? 0;
    const outputTokens = payload.usageMetadata?.candidatesTokenCount ?? 0;
    return {
      provider: 'gemini',
      modelId: request.modelId,
      content,
      toolCalls,
      finishReason: candidate?.finishReason ?? 'STOP',
      usage: {
        inputTokens,
        outputTokens,
        totalTokens: payload.usageMetadata?.totalTokenCount ?? inputTokens + outputTokens,
      },
    };
  }

  async *stream(
    request: GenerateRequest,
    apiKey: string,
    options: ProviderRequestOptions = {},
  ): AsyncIterable<StreamChunk> {
    if (!apiKey.trim()) {
      throw new ProviderError('gemini', 'missing_credentials', 'GEMINI_API_KEY is not configured', 401, false);
    }
    const baseUrl = (options.baseUrl ?? DEFAULT_GEMINI_BASE_URL).replace(/\/+$/, '');
    const res = await fetchWithRetry(
      'gemini',
      `${baseUrl}/models/${encodeURIComponent(request.modelId)}:streamGenerateContent?alt=sse`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(this.buildBody(request)),
      },
      options,
    );

    if (!res.body) {
      throw new ProviderError('gemini', 'upstream_error', 'Gemini stream response had no body', 502, false);
    }

    let lastFinish = 'STOP';
    for await (const evt of parseSseStream(res.body)) {
      if (evt.data === '[DONE]') break;
      const chunk = JSON.parse(evt.data) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string; functionCall?: { name: string; args?: Record<string, unknown> } }> };
          finishReason?: string;
        }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number };
      };
      const candidate = chunk.candidates?.[0];
      if (candidate?.finishReason) lastFinish = candidate.finishReason;
      for (const part of candidate?.content?.parts ?? []) {
        if (part.text) {
          yield { type: 'text_delta', textDelta: part.text };
        }
        if (part.functionCall) {
          yield {
            type: 'tool_call',
            toolCall: {
              id: `gem_tc_${Date.now()}`,
              name: part.functionCall.name,
              arguments: part.functionCall.args ?? {},
            },
          };
        }
      }
      if (chunk.usageMetadata) {
        const inputTokens = chunk.usageMetadata.promptTokenCount ?? 0;
        const outputTokens = chunk.usageMetadata.candidatesTokenCount ?? 0;
        yield {
          type: 'usage',
          usage: {
            inputTokens,
            outputTokens,
            totalTokens: chunk.usageMetadata.totalTokenCount ?? inputTokens + outputTokens,
          },
        };
      }
    }
    yield { type: 'done', finishReason: lastFinish };
  }
}
