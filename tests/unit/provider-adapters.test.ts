import { describe, expect, it, vi } from 'vitest'
import {
  AnthropicAdapter,
  GeminiAdapter,
  OpenAIAdapter,
  getProviderAdapter,
  assertModelSelectable,
  fetchWithRetry,
  type ProviderAdapter,
} from '@codx/providers'
import { ProviderError, type ModelCapabilities } from '@codx/shared'

const baseUrl = 'https://provider.test/v1'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

async function collectStream(adapter: ProviderAdapter, body: string): Promise<Array<{ type: string; textDelta?: string; finishReason?: string }>> {
  const fetchImpl: typeof fetch = async () => new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  })
  const output = []
  for await (const chunk of adapter.stream({ modelId: 'mock-model', messages: [{ role: 'user', content: 'hello' }] }, 'mock-key', { baseUrl, fetchImpl })) {
    output.push(chunk)
  }
  return output
}

describe('provider adapter discovery contracts', () => {
  it('discovers OpenAI model IDs through an injected transport', async () => {
    const fetchImpl: typeof fetch = async (input, init) => {
      expect(String(input)).toBe(`${baseUrl}/models`)
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer mock-key')
      return jsonResponse({ data: [{ id: 'mock-chat', owned_by: 'fixture' }] })
    }
    const models = await new OpenAIAdapter().discoverModels('mock-key', { baseUrl, fetchImpl })
    expect(models).toHaveLength(1)
    expect(models[0]).toMatchObject({ provider: 'openai', modelId: 'mock-chat', available: true })
  })

  it('discovers models through a configured OpenAI-compatible gateway', async () => {
    const fetchImpl: typeof fetch = async (input, init) => {
      expect(String(input)).toBe(`${baseUrl}/models`)
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer gateway-key')
      return jsonResponse({ data: [{ id: 'router-model' }] })
    }
    const adapter = new OpenAIAdapter({ provider: 'openai_compatible', displayName: 'Gateway' })
    const models = await adapter.discoverModels('gateway-key', { baseUrl, fetchImpl })
    expect(models).toMatchObject([{ provider: 'openai_compatible', modelId: 'router-model', available: true }])
  })


  it.each([
    ['groq', 'https://api.groq.com/openai/v1'],
    ['openrouter', 'https://openrouter.ai/api/v1'],
    ['deepseek', 'https://api.deepseek.com'],
    ['mistral', 'https://api.mistral.ai/openai/v1'],
    ['xai', 'https://api.x.ai/v1'],
    ['together', 'https://api.together.ai/v1'],
    ['fireworks', 'https://api.fireworks.ai/inference/v1'],
    ['cerebras', 'https://api.cerebras.ai/v1'],
  ] as const)('discovers %s models through its OpenAI-compatible endpoint', async (provider, endpoint) => {
    const fetchImpl: typeof fetch = async (input, init) => {
      expect(String(input)).toBe(endpoint + '/models')
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer preset-key')
      return jsonResponse({ data: [{ id: provider + '-fixture' }] })
    }
    const models = await getProviderAdapter(provider).discoverModels('preset-key', { fetchImpl })
    expect(models).toMatchObject([{ provider, modelId: provider + '-fixture', available: true }])
  })

  it('discovers Anthropic models and sends the required version header', async () => {
    const fetchImpl: typeof fetch = async (_input, init) => {
      expect(new Headers(init?.headers).get('x-api-key')).toBe('mock-key')
      expect(new Headers(init?.headers).get('anthropic-version')).toBeTruthy()
      return jsonResponse({ data: [{ id: 'claude-fixture', display_name: 'Claude Fixture' }] })
    }
    const models = await new AnthropicAdapter().discoverModels('mock-key', { baseUrl, fetchImpl })
    expect(models[0]).toMatchObject({ provider: 'anthropic', modelId: 'claude-fixture', displayName: 'Claude Fixture' })
  })

  it('filters Gemini models to those supporting generation and records stream support', async () => {
    const fetchImpl: typeof fetch = async (_input, init) => {
      expect(new Headers(init?.headers).get('x-goog-api-key')).toBe('mock-key')
      return jsonResponse({ models: [
        { name: 'models/gemini-fixture', displayName: 'Gemini Fixture', supportedGenerationMethods: ['generateContent', 'streamGenerateContent'] },
        { name: 'models/embed-fixture', supportedGenerationMethods: ['embedContent'] },
      ] })
    }
    const models = await new GeminiAdapter().discoverModels('mock-key', { baseUrl, fetchImpl })
    expect(models).toHaveLength(1)
    expect(models[0]).toMatchObject({ provider: 'gemini', modelId: 'gemini-fixture', supportsStreaming: true })
  })

  it('rejects missing credentials without making a request', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
    await expect(new OpenAIAdapter().discoverModels('  ', { fetchImpl })).rejects.toMatchObject({ code: 'PROVIDER_MISSING_CREDENTIALS' })
    expect(fetchImpl).not.toHaveBeenCalled()
  })
})

describe('provider model selection and retry boundaries', () => {
  const verifiedModel: ModelCapabilities = {
    provider: 'openai', modelId: 'mock-model', displayName: 'Mock Model',
    available: true, enabled: true, supportsTools: false, supportsStreaming: true,
    supportsImages: false, supportsFiles: false, supportsStructuredOutput: false,
  }

  it('selects only an available, enabled model registered for that provider', () => {
    expect(assertModelSelectable([verifiedModel], 'openai', 'mock-model')).toEqual(verifiedModel)
    expect(() => assertModelSelectable([verifiedModel], 'anthropic', 'mock-model')).toThrow(ProviderError)
    expect(() => assertModelSelectable([{ ...verifiedModel, available: false }], 'openai', 'mock-model')).toThrow(/unavailable/)
    expect(() => assertModelSelectable([{ ...verifiedModel, enabled: false }], 'openai', 'mock-model')).toThrow(/disabled/)
  })

  it('retries a retryable upstream error once and does not retry authentication errors', async () => {
    let retryAttempts = 0
    const retried = await fetchWithRetry('openai', `${baseUrl}/models`, { method: 'GET' }, {
      maxRetries: 1,
      fetchImpl: async () => ++retryAttempts === 1 ? jsonResponse({ error: 'temporary' }, 503) : jsonResponse({ ok: true }),
    })
    expect(retried.ok).toBe(true)
    expect(retryAttempts).toBe(2)

    let authAttempts = 0
    await expect(fetchWithRetry('openai', `${baseUrl}/models`, { method: 'GET' }, {
      maxRetries: 3,
      fetchImpl: async () => { authAttempts++; return jsonResponse({ error: 'unauthorized' }, 401) },
    })).rejects.toMatchObject({ code: 'PROVIDER_UNAUTHORIZED' })
    expect(authAttempts).toBe(1)
  })

  it('does not start a request with an already-aborted signal and propagates an in-flight abort', async () => {
    const alreadyAborted = new AbortController()
    alreadyAborted.abort()
    const neverFetch = vi.fn<typeof fetch>()
    await expect(fetchWithRetry('openai', `${baseUrl}/models`, { method: 'GET' }, {
      signal: alreadyAborted.signal,
      fetchImpl: neverFetch,
    })).rejects.toMatchObject({ code: 'PROVIDER_TIMEOUT', statusCode: 499 })
    expect(neverFetch).not.toHaveBeenCalled()

    const controller = new AbortController()
    const pendingFetch: typeof fetch = async (_input, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
    })
    const pending = fetchWithRetry('openai', `${baseUrl}/models`, { method: 'GET' }, { signal: controller.signal, fetchImpl: pendingFetch })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ code: 'PROVIDER_TIMEOUT', statusCode: 499 })
  })
})

describe('provider SSE parsing', () => {
  it('parses OpenAI deltas, usage and completion across chunk boundaries', async () => {
    const payload = [
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'Hel' } }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ delta: { content: 'lo' }, finish_reason: 'stop' }] })}\n\n`,
      `data: ${JSON.stringify({ usage: { prompt_tokens: 2, completion_tokens: 1, total_tokens: 3 } })}\n\n`,
      'data: [DONE]\n\n',
    ].join('')
    const splitBody: typeof fetch = async () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        const bytes = new TextEncoder().encode(payload)
        controller.enqueue(bytes.slice(0, 17))
        controller.enqueue(bytes.slice(17, 61))
        controller.enqueue(bytes.slice(61))
        controller.close()
      },
    }), { status: 200 })
    const chunks = []
    for await (const chunk of new OpenAIAdapter().stream(
      { modelId: 'mock-model', messages: [{ role: 'user', content: 'hello' }] },
      'mock-key', { baseUrl, fetchImpl: splitBody },
    )) chunks.push(chunk)
    expect(chunks.filter((chunk) => chunk.type === 'text_delta').map((chunk) => chunk.textDelta).join('')).toBe('Hello')
    expect(chunks.find((chunk) => chunk.type === 'usage')?.usage).toMatchObject({ totalTokens: 3 })
    expect(chunks.at(-1)).toMatchObject({ type: 'done', finishReason: 'stop' })
  })

  it('parses Anthropic text and completion events', async () => {
    const chunks = await collectStream(new AnthropicAdapter(), [
      `data: ${JSON.stringify({ type: 'message_start', message: { usage: { input_tokens: 3 } } })}\n\n`,
      `data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'hello' } })}\n\n`,
      `data: ${JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } })}\n\n`,
    ].join(''))
    expect(chunks.find((chunk) => chunk.type === 'text_delta')?.textDelta).toBe('hello')
    expect(chunks.at(-1)).toMatchObject({ type: 'done', finishReason: 'end_turn' })
  })

  it('parses Gemini text events', async () => {
    const chunks = await collectStream(new GeminiAdapter(),
      `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: 'hello' }] }, finishReason: 'STOP' }] })}\n\n`)
    expect(chunks.find((chunk) => chunk.type === 'text_delta')?.textDelta).toBe('hello')
    expect(chunks.at(-1)).toMatchObject({ type: 'done', finishReason: 'STOP' })
  })
})
