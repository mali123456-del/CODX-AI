import { Agent, buildConnector, fetch as undiciFetch } from 'undici';
import {
  SecurityViolationError,
  createPinnedLookup,
  resolveOutboundTarget,
  type PinnedAddressMap,
  type PinnedLookup,
  type SsrfValidationOptions,
} from '@codx/shared';

export interface FetchOutcome {
  /** The URL that was requested at this hop (post-validation). */
  requestedUrl: string;
  /** Hostname the connection was actually established to. */
  hostname: string;
  status: number;
  contentType: string;
  location: string | null;
  body: Uint8Array;
}

export interface FetchCallOptions {
  signal?: AbortSignal;
  maxBodyBytes?: number;
}

/**
 * A transport that performs exactly one validated HTTP request. Redirects are
 * not followed: the caller re-validates every hop so that a redirect cannot
 * move a crawl to a private network.
 */
export interface CrawlTransport {
  fetch(url: string, options?: FetchCallOptions): Promise<FetchOutcome>;
  close(): Promise<void>;
}

export interface SecureTransportOptions {
  ssrf: SsrfValidationOptions;
  headers?: Record<string, string>;
  connectTimeoutMs?: number;
  maxBodyBytes?: number;
  /** Addresses captured by earlier validations. Populated as the crawl proceeds. */
  pins?: PinnedAddressMap;
  /**
   * Override the resolver used during validation (defaults to `dns.lookup`).
   * Injecting a resolver that returns different answers across calls is how the
   * DNS-rebinding regression test proves the connection layer ignores any later
   * resolver answer and stays pinned to the first validated address.
   */
  resolveDns?: (hostname: string) => Promise<string[]>;
  /**
   * Test hook: replaces the socket connector. Receives the pinned lookup that
   * was created from the validated address map, so tests can assert that
   * Node's own resolver is never used to pick the connect address.
   */
  connectorFactory?: (lookup: PinnedLookup) => unknown;
}

/**
 * Build a transport whose socket-level DNS resolution is pinned to addresses
 * that already passed SSRF validation.
 *
 * Security contract:
 * 1. Every URL is validated with `resolveOutboundTarget`, which rejects
 *    non-http(s) schemes, embedded credentials, blocked hostnames, allowlist
 *    misses and any private/reserved DNS answer.
 * 2. Only the validated addresses are written into the pin map.
 * 3. The undici connector is built with `lookup = createPinnedLookup(pins)`.
 *    Node consults that lookup for every connect, so the OS resolver is never
 *    asked a second time. A hostname with no validated entry fails closed with
 *    `EAI_FAIL` instead of falling back to a fresh lookup. This is what closes
 *    the DNS-rebinding window between validation and connection.
 * 4. Only the address resolution is overridden. The original hostname is still
 *    passed as the TLS `servername`, so TLS hostname verification is preserved.
 * 5. Response bodies are read with a byte budget enforced per chunk, so a
 *    missing or lying `Content-Length` cannot bypass the cap.
 */
export function createSecureTransport(options: SecureTransportOptions): CrawlTransport {
  const pins: PinnedAddressMap = options.pins ?? new Map<string, string[]>();
  const connectTimeoutMs = options.connectTimeoutMs ?? 10_000;
  const defaultMaxBodyBytes = options.maxBodyBytes ?? 2 * 1024 * 1024;
  const lookup = createPinnedLookup(pins);
  const connector = options.connectorFactory
    ? (options.connectorFactory(lookup) as ReturnType<typeof buildConnector>)
    : buildConnector({ lookup, timeout: connectTimeoutMs });
  const dispatcher = new Agent({
    connect: connector,
    allowH2: false,
    headersTimeout: connectTimeoutMs,
    bodyTimeout: connectTimeoutMs,
    connections: 4,
  });
  const validationSsrf: SsrfValidationOptions = options.resolveDns
    ? { ...options.ssrf, resolveDns: options.resolveDns }
    : options.ssrf;

  return {
    async fetch(url, callOptions = {}) {
      const target = await resolveOutboundTarget(url, validationSsrf);
      const hostname = target.url.hostname.toLowerCase();
      const existing = pins.get(hostname);
      if (existing) {
        for (const ip of target.addresses) {
          if (!existing.includes(ip)) existing.push(ip);
        }
      } else {
        pins.set(hostname, [...target.addresses]);
      }

      const maxBodyBytes = callOptions.maxBodyBytes ?? defaultMaxBodyBytes;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), connectTimeoutMs);
      const onExternalAbort = () => controller.abort();
      if (callOptions.signal) {
        if (callOptions.signal.aborted) controller.abort();
        else callOptions.signal.addEventListener('abort', onExternalAbort, { once: true });
      }
      try {
        const res = await undiciFetch(target.url.toString(), {
          method: 'GET',
          redirect: 'manual',
          headers: options.headers,
          signal: controller.signal as AbortSignal,
          dispatcher,
        } as Parameters<typeof undiciFetch>[1]);

        const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
        const location = res.headers.get('location');
        const declared = Number.parseInt(res.headers.get('content-length') ?? '', 10);
        if (Number.isFinite(declared) && declared > maxBodyBytes) {
          await res.body?.cancel().catch(() => undefined);
          throw new SecurityViolationError(
            'RESPONSE_TOO_LARGE',
            `Declared Content-Length ${declared} exceeds the ${maxBodyBytes} byte cap`,
          );
        }
        const body = await readBoundedBody(res, maxBodyBytes);
        return {
          requestedUrl: target.url.toString(),
          hostname,
          status: res.status,
          contentType,
          location,
          body,
        };
      } finally {
        clearTimeout(timer);
        callOptions.signal?.removeEventListener('abort', onExternalAbort);
      }
    },
    close: async () => {
      await dispatcher.close().catch(() => undefined);
    },
  };
}

/**
 * Read a response body while enforcing a byte budget on the streamed chunks.
 * `Content-Length` is never trusted as the only limit.
 */
export async function readBoundedBody(res: Response, maxBodyBytes: number): Promise<Uint8Array> {
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBodyBytes) {
        await reader.cancel().catch(() => undefined);
        throw new SecurityViolationError(
          'RESPONSE_TOO_LARGE',
          `Response body exceeded the ${maxBodyBytes} byte cap`,
        );
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Reader already released.
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Adapt an injected `fetch` implementation into a `CrawlTransport`. Used by
 * deterministic tests to exercise crawler-level SSRF/redirect/robots logic.
 * Real network behaviour is exercised by `createSecureTransport`.
 */
export function createFetchImplTransport(
  fetchImpl: typeof fetch,
  options: {
    ssrf: SsrfValidationOptions;
    headers?: Record<string, string>;
    timeoutMs?: number;
    maxBodyBytes?: number;
  },
): CrawlTransport {
  const timeoutMs = options.timeoutMs ?? 10_000;
  const defaultMaxBodyBytes = options.maxBodyBytes ?? 2 * 1024 * 1024;
  return {
    async fetch(url, callOptions = {}) {
      const target = await resolveOutboundTarget(url, options.ssrf);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const onExternalAbort = () => controller.abort();
      if (callOptions.signal) {
        if (callOptions.signal.aborted) controller.abort();
        else callOptions.signal.addEventListener('abort', onExternalAbort, { once: true });
      }
      try {
        const res = await fetchImpl(target.url.toString(), {
          method: 'GET',
          redirect: 'manual',
          headers: options.headers,
          signal: callOptions.signal ?? controller.signal,
        });
        const maxBodyBytes = callOptions.maxBodyBytes ?? defaultMaxBodyBytes;
        const declared = Number.parseInt(res.headers.get('content-length') ?? '', 10);
        if (Number.isFinite(declared) && declared > maxBodyBytes) {
          await res.body?.cancel().catch(() => undefined);
          throw new SecurityViolationError(
            'RESPONSE_TOO_LARGE',
            `Declared Content-Length ${declared} exceeds the ${maxBodyBytes} byte cap`,
          );
        }
        const body = await readBoundedBody(res, maxBodyBytes);
        return {
          requestedUrl: target.url.toString(),
          hostname: target.url.hostname.toLowerCase(),
          status: res.status,
          contentType: (res.headers.get('content-type') ?? '').toLowerCase(),
          location: res.headers.get('location'),
          body,
        };
      } finally {
        clearTimeout(timer);
        callOptions.signal?.removeEventListener('abort', onExternalAbort);
      }
    },
    close: async () => undefined,
  };
}
