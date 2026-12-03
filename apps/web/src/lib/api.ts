// API client for CODX AI web frontend
// All requests go to the backend; API keys are never stored in frontend code.

// Use VITE_API_URL env var when available (injected at build time)
const API_BASE = ((import.meta as unknown as { env?: { VITE_API_URL?: string } }).env?.VITE_API_URL ?? '') + '/api/v1'

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly body?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

function getToken(): string | null {
  return localStorage.getItem('codx_token')
}

export function setToken(token: string): void {
  localStorage.setItem('codx_token', token)
}

export function clearToken(): void {
  localStorage.removeItem('codx_token')
}

export async function apiRequest<T = unknown>(
  path: string,
  options: RequestInit & { params?: Record<string, string> } = {},
): Promise<T> {
  const { params, ...fetchOptions } = options
  const url = new URL(API_BASE + path, window.location.origin)
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, v)
    }
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(fetchOptions.headers as Record<string, string> ?? {}),
  }

  const token = getToken()
  if (token) headers['Authorization'] = `Bearer ${token}`

  const response = await fetch(url.toString(), { ...fetchOptions, headers })

  if (!response.ok) {
    let body: unknown
    try { body = await response.json() } catch { /* ignore */ }
    const message = (body as { error?: string })?.error ?? response.statusText
    throw new ApiError(response.status, message, body)
  }

  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

export async function* streamConversationMessage(
  conversationId: string,
  payload: {
    content: string
    role?: 'user'
    modelId?: string
    provider?: string
    attachmentIds?: string[]
  },
  signal?: AbortSignal,
): AsyncGenerator<
  | { type: 'delta'; content: string }
  | { type: 'message'; message: unknown }
  | { type: 'error'; error: string }
  | { type: 'done' }
> {
  const token = getToken()
  const response = await fetch(
    `${API_BASE}/conversations/${conversationId}/messages`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal,
      body: JSON.stringify({ ...payload, stream: true }),
    },
  )

  if (!response.ok || !response.body) {
    let body: unknown
    try { body = await response.json() } catch { /* ignore */ }
    const message = (body as { error?: string })?.error ?? response.statusText
    yield { type: 'error', error: message }
    return
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') { yield { type: 'done' }; return }
      try {
        const parsed = JSON.parse(data) as { type: string; content?: string; message?: unknown; error?: string }
        if (parsed.type === 'delta' && parsed.content) yield { type: 'delta', content: parsed.content }
        else if (parsed.type === 'message') yield { type: 'message', message: parsed.message }
        else if (parsed.type === 'error') yield { type: 'error', error: parsed.error ?? 'Unknown error' }
        else if (parsed.type === 'done') { yield { type: 'done' }; return }
      } catch { /* malformed chunk — skip */ }
    }
  }
  yield { type: 'done' }
}
