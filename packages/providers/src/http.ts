import { ProviderError, type ProviderId } from '@codx/shared';
import type { ProviderRequestOptions } from './types.js';

export function classifyHttpStatus(
  provider: ProviderId,
  status: number,
  bodyText: string,
): ProviderError {
  const lower = bodyText.toLowerCase();
  if (status === 401 || status === 403) {
    return new ProviderError(provider, 'unauthorized', `Authentication failed (${status}): ${bodyText.slice(0, 200)}`, 401, false);
  }
  if (status === 429) {
    const isQuota = lower.includes('quota') || lower.includes('billing') || lower.includes('insufficient_quota');
    return new ProviderError(
      provider,
      isQuota ? 'quota_exceeded' : 'rate_limited',
      `${isQuota ? 'Quota exceeded' : 'Rate limited'} (${status}): ${bodyText.slice(0, 200)}`,
      429,
      !isQuota,
    );
  }
  if (status === 404) {
    return new ProviderError(provider, 'model_unavailable', `Model or endpoint unavailable (404): ${bodyText.slice(0, 200)}`, 404, false);
  }
  if (status === 400 || status === 422) {
    return new ProviderError(provider, 'invalid_request', `Invalid provider request (${status}): ${bodyText.slice(0, 200)}`, 400, false);
  }
  return new ProviderError(provider, 'upstream_error', `Upstream provider error (${status}): ${bodyText.slice(0, 200)}`, 502, status >= 500);
}

export async function fetchWithRetry(
  provider: ProviderId,
  url: string,
  init: RequestInit,
  options: ProviderRequestOptions = {},
): Promise<Response> {
  const fetchFn = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const maxRetries = options.maxRetries ?? 2;

  if (options.signal?.aborted) {
    throw new ProviderError(provider, 'timeout', 'Provider request cancelled by client', 499, false);
  }

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const abortFromCaller = () => controller.abort();
    if (options.signal?.aborted) controller.abort();
    else options.signal?.addEventListener('abort', abortFromCaller, { once: true });
    try {
      const response = await fetchFn(url, { ...init, signal: controller.signal });
      clearTimeout(timer);
      if (response.ok) {
        options.signal?.removeEventListener('abort', abortFromCaller);
        return response;
      }
      const errText = await response.text().catch(() => '');
      const classified = classifyHttpStatus(provider, response.status, errText);
      if (!classified.retryable || attempt === maxRetries) {
        throw classified;
      }
      lastError = classified;
    } catch (err) {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', abortFromCaller);
      if (options.signal?.aborted) {
        throw new ProviderError(provider, 'timeout', 'Provider request cancelled by client', 499, false);
      }
      if (err instanceof ProviderError) {
        if (!err.retryable || attempt === maxRetries) throw err;
        lastError = err;
      } else if ((err as Error).name === 'AbortError') {
        const timeoutErr = new ProviderError(provider, 'timeout', `Provider request timed out after ${timeoutMs}ms`, 504, true);
        if (attempt === maxRetries) throw timeoutErr;
        lastError = timeoutErr;
      } else {
        const netErr = new ProviderError(provider, 'network_error', `Network error: ${(err as Error).message}`, 502, true);
        if (attempt === maxRetries) throw netErr;
        lastError = netErr;
      }
    }
    options.signal?.removeEventListener('abort', abortFromCaller);
    const backoffMs = Math.min(2000, 150 * Math.pow(2, attempt));
    await new Promise((r) => setTimeout(r, backoffMs));
  }
  throw lastError instanceof Error
    ? lastError
    : new ProviderError(provider, 'upstream_error', 'Unknown provider failure', 502, false);
}

export async function* parseSseStream(stream: ReadableStream<Uint8Array>): AsyncIterable<{ event?: string; data: string }> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sepIndex: number;
      while ((sepIndex = buffer.indexOf('\n\n')) !== -1 || (sepIndex = buffer.indexOf('\r\n\r\n')) !== -1) {
        const isCrlf = buffer.slice(sepIndex, sepIndex + 4) === '\r\n\r\n';
        const rawBlock = buffer.slice(0, sepIndex);
        buffer = buffer.slice(sepIndex + (isCrlf ? 4 : 2));

        let eventName: string | undefined;
        const dataLines: string[] = [];
        for (const line of rawBlock.split(/\r?\n/)) {
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataLines.push(line.slice(5).trimStart());
          }
        }
        if (dataLines.length > 0) {
          yield { event: eventName, data: dataLines.join('\n') };
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}
