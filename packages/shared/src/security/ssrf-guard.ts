import { Agent, buildConnector, fetch as undiciFetch } from 'undici';
import dnsPromises from 'node:dns/promises';
import { type LookupOptions, type LookupAddress } from 'node:dns';
import net from 'node:net';
import { SecurityViolationError } from '../errors.js';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  '169.254.169.254',
  '0.0.0.0',
  '::1',
]);

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, '').toLowerCase();
  if (clean.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(clean.slice(7));
  }
  const version = net.isIP(clean);
  if (version === 4) {
    const parts = clean.split('.').map(Number);
    const [a = 0, b = 0] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast/reserved
    return false;
  }
  if (version === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // ULA fc00::/7
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
      return true; // fe80::/10 link-local
    }
    if (clean.startsWith('ff')) return true; // multicast
    return false;
  }
  return true;
}

export interface SsrfValidationOptions {
  allowedDomains?: string[];
  resolveDns?: (hostname: string) => Promise<string[]>;
  /**
   * Optional shared pin map. `resolveOutboundTarget` records accepted
   * addresses here so a pinned transport can reuse them without re-querying
   * DNS. Validation itself does not depend on this field.
   */
  pinMap?: PinnedAddressMap;
}

export interface ValidatedOutboundTarget {
  url: URL;
  addresses: string[];
}

/**
 * A per-hostname map of validated IP addresses. The pinned lookup consults this
 * map at connection time; any hostname that has not been validated throws,
 * ensuring the underlying transport never falls back to the resolver.
 */
export type PinnedAddressMap = Map<string, string[]>;

export type PinnedLookupResult =
  | { address: string; family: 4 | 6 }
  | Array<{ address: string; family: 4 | 6 }>;

export type PinnedLookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

export type PinnedLookupOptions = LookupOptions;

/** Node `net.LookupFunction`-compatible signature used by the pinned transport. */
export type PinnedLookup = (
  hostname: string,
  options: PinnedLookupOptions,
  callback: (
    err: NodeJS.ErrnoException | null,
    address: string | LookupAddress[],
    family?: number,
  ) => void,
) => void;

/**
 * Create a Node `net.LookupFunction`-compatible resolver that consults a
 * pre-validated address map for every connection. If the queried hostname has
 * no validated entry, the lookup fails closed with `EAI_FAIL`; this is what
 * makes the protection connection-level: even if the OS resolver would answer
 * with a private address after this point, we never ask it.
 *
 * TLS hostname/SNI verification is preserved: this function only overrides
 * address resolution. The original request hostname continues to flow through
 * to `tls.connect({ servername })`, so certificate validation is unchanged.
 */
export function createPinnedLookup(pins: PinnedAddressMap): PinnedLookup {
  return function pinnedLookup(hostname: string, optionsOrCallback: PinnedLookupOptions | PinnedLookupCallback, maybeCallback?: PinnedLookupCallback): void {
    const options =
      typeof optionsOrCallback === 'function' ? ({} as PinnedLookupOptions) : optionsOrCallback;
    const callback =
      typeof optionsOrCallback === 'function' ? optionsOrCallback : maybeCallback!;
    const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, '');
    const ips = pins.get(normalized);
    if (!ips || ips.length === 0) {
      const err: NodeJS.ErrnoException = Object.assign(
        new Error(`DNS pinning refused connection to ${hostname}: hostname not validated`),
        { code: 'EAI_FAIL' },
      );
      callback(err, '');
      return;
    }
    const results = ips.map((address) => ({
      address,
      family: (net.isIP(address) === 6 ? 6 : 4) as number,
    }));
    if (options.all) {
      callback(null, results);
      return;
    }
    const familyNum = typeof options.family === 'string'
      ? (options.family === 'IPv6' ? 6 : 4)
      : (options.family ?? 0); // 0 = "any" (match Node default)
    if (familyNum === 4 || familyNum === 6) {
      const match = results.find((r) => r.family === familyNum);
      if (!match) {
        const err: NodeJS.ErrnoException = Object.assign(
          new Error(`DNS pinning has no ${familyNum}-family address for ${hostname}`),
          { code: 'EAI_FAMILY' },
        );
        callback(err, '');
        return;
      }
      callback(null, match.address, match.family);
      return;
    }
    // familyNum === 0 (any): return first available
    const first = results[0]!;
    callback(null, first.address, first.family);
  };
}

export async function resolveOutboundTarget(
  rawUrl: string,
  options: SsrfValidationOptions = {},
): Promise<ValidatedOutboundTarget> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SecurityViolationError('SSRF_INVALID_URL', `Invalid URL: ${rawUrl}`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SecurityViolationError('SSRF_BLOCKED_SCHEME', `Blocked URL scheme: ${parsed.protocol}`);
  }

  if (parsed.username || parsed.password) {
    throw new SecurityViolationError('SSRF_CREDENTIALS_IN_URL', 'Embedded credentials in URLs are not allowed');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.internal') || hostname.endsWith('.local')) {
    throw new SecurityViolationError('SSRF_BLOCKED_HOST', `Blocked internal/local hostname: ${hostname}`);
  }

  if (options.allowedDomains && options.allowedDomains.length > 0) {
    const allowed = options.allowedDomains.some((domain) => {
      const d = domain.toLowerCase().trim();
      return hostname === d || hostname.endsWith(`.${d}`);
    });
    if (!allowed) {
      throw new SecurityViolationError('SSRF_DOMAIN_NOT_ALLOWED', `Domain not in allowlist: ${hostname}`);
    }
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new SecurityViolationError('SSRF_PRIVATE_IP', `Blocked private or reserved IP address: ${hostname}`);
    }
    return { url: parsed, addresses: [hostname] };
  }

  const resolver =
    options.resolveDns ??
    (async (host: string) => {
      const records = await dnsPromises.lookup(host, { all: true });
      return records.map((r) => r.address);
    });

  let ips: string[];
  try {
    ips = await resolver(hostname);
  } catch {
    throw new SecurityViolationError('SSRF_DNS_FAILED', `Failed to resolve hostname: ${hostname}`);
  }

  if (ips.length === 0) {
    throw new SecurityViolationError('SSRF_DNS_EMPTY', `No DNS addresses resolved for: ${hostname}`);
  }

  for (const ip of ips) {
    if (isPrivateOrReservedIp(ip)) {
      throw new SecurityViolationError(
        'SSRF_PRIVATE_IP_RESOLVED',
        `Hostname ${hostname} resolved to blocked IP ${ip}`,
      );
    }
  }

  return { url: parsed, addresses: ips };
}

export interface ProviderBaseUrlValidationOptions {
  /**
   * Allow loopback/RFC1918/ULA targets. Required for local runtimes (Ollama on
   * 127.0.0.1:11434) and self-hosted OpenAI-compatible gateways on a LAN.
   * Cloud-metadata (169.254.0.0/16), 0.0.0.0 and multicast remain blocked
   * unconditionally in both modes.
   */
  allowPrivateNetwork?: boolean;
  resolveDns?: (hostname: string) => Promise<string[]>;
}

/** Hostnames that stay blocked even when private networks are allowed. */
const ALWAYS_BLOCKED_HOSTNAMES = new Set([
  'metadata.google.internal',
  'metadata',
  '169.254.169.254',
  '0.0.0.0',
]);

function assertIpAllowedForProvider(ip: string, allowPrivateNetwork: boolean): void {
  const clean = ip.replace(/^\[|\]$/g, '');
  const version = net.isIP(clean);
  if (version === 4) {
    const [a = 0, b = 0] = clean.split('.').map(Number);
    if (a === 169 && b === 254) {
      throw new SecurityViolationError('SSRF_METADATA_IP', `Blocked link-local/cloud-metadata address: ${clean}`);
    }
    if (a === 0 || a >= 224) {
      throw new SecurityViolationError('SSRF_PRIVATE_IP', `Blocked reserved or multicast address: ${clean}`);
    }
    if (!allowPrivateNetwork && isPrivateOrReservedIp(clean)) {
      throw new SecurityViolationError('SSRF_PRIVATE_IP', `Blocked private or reserved IP address: ${clean}`);
    }
    return;
  }
  if (version === 6) {
    const lower = clean.toLowerCase();
    if (lower === '::' || lower.startsWith('ff')) {
      throw new SecurityViolationError('SSRF_PRIVATE_IP', `Blocked reserved or multicast address: ${clean}`);
    }
    if (!allowPrivateNetwork && isPrivateOrReservedIp(clean)) {
      throw new SecurityViolationError('SSRF_PRIVATE_IP', `Blocked private or reserved IP address: ${clean}`);
    }
    return;
  }
  throw new SecurityViolationError('SSRF_INVALID_URL', `Invalid IP address: ${clean}`);
}

/**
 * Validate a user-configured provider base URL (BYOK gateway / local runtime)
 * before it is stored or used for outbound requests.
 *
 * Differences from `resolveOutboundTarget` (crawler policy):
 * - `localhost`/`*.local` hostnames are permitted when `allowPrivateNetwork`
 *   is set, because local runtimes legitimately live there.
 * - Cloud metadata (169.254.169.254, metadata.google.internal) and
 *   link-local 169.254.0.0/16 are blocked in BOTH modes.
 * - Embedded credentials are rejected in both modes (secret-leak prevention).
 * - DNS is resolved and every resulting address is checked (anti-rebinding at
 *   validation time).
 */
export async function validateProviderBaseUrl(
  rawUrl: string,
  options: ProviderBaseUrlValidationOptions = {},
): Promise<ValidatedOutboundTarget> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SecurityViolationError('SSRF_INVALID_URL', `Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SecurityViolationError('SSRF_BLOCKED_SCHEME', `Blocked URL scheme: ${parsed.protocol}`);
  }
  if (parsed.username || parsed.password) {
    throw new SecurityViolationError('SSRF_CREDENTIALS_IN_URL', 'Embedded credentials in URLs are not allowed');
  }

  const allowPrivate = options.allowPrivateNetwork === true;
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (ALWAYS_BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.internal')) {
    throw new SecurityViolationError('SSRF_BLOCKED_HOST', `Blocked internal/metadata hostname: ${hostname}`);
  }
  if (!allowPrivate) {
    if (
      hostname === 'localhost' ||
      hostname.endsWith('.local') ||
      BLOCKED_HOSTNAMES.has(hostname)
    ) {
      throw new SecurityViolationError('SSRF_BLOCKED_HOST', `Blocked internal/local hostname: ${hostname}`);
    }
  }

  if (net.isIP(hostname) !== 0) {
    assertIpAllowedForProvider(hostname, allowPrivate);
    return { url: parsed, addresses: [hostname] };
  }

  const resolver =
    options.resolveDns ??
    (async (host: string) => {
      const records = await dnsPromises.lookup(host, { all: true });
      return records.map((r) => r.address);
    });

  let ips: string[];
  try {
    ips = await resolver(hostname);
  } catch {
    throw new SecurityViolationError('SSRF_DNS_FAILED', `Failed to resolve hostname: ${hostname}`);
  }
  if (ips.length === 0) {
    throw new SecurityViolationError('SSRF_DNS_EMPTY', `No DNS addresses resolved for: ${hostname}`);
  }
  for (const ip of ips) {
    assertIpAllowedForProvider(ip, allowPrivate);
  }
  return { url: parsed, addresses: ips };
}

/**
 * Create a fetch transport whose connection-time DNS lookup is pinned to the
 * addresses validated for a user-configured provider endpoint. Redirects and
 * cross-origin requests are disabled so a gateway cannot pivot to another host.
 */
export interface PinnedProviderTransport {
  fetch: typeof fetch;
  close: () => Promise<void>;
}

export async function createPinnedProviderTransport(
  rawUrl: string,
  options: ProviderBaseUrlValidationOptions = {},
): Promise<PinnedProviderTransport> {
  const target = await validateProviderBaseUrl(rawUrl, options);
  const hostname = target.url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const pins: PinnedAddressMap = new Map([[hostname, target.addresses]]);
  const agent = new Agent({
    connect: buildConnector({ lookup: createPinnedLookup(pins), timeout: 10_000 }),
    allowH2: false,
    connections: 4,
  });

  const secureFetch: typeof fetch = async (input, init) => {
    const requestUrl = input instanceof URL
      ? input
      : new URL(typeof input === 'string' ? input : input.url);
    if (requestUrl.origin !== target.url.origin) {
      throw new SecurityViolationError(
        'SSRF_PROVIDER_ORIGIN_CHANGED',
        'Provider transport refused a request or redirect to a different origin',
      );
    }
    const response = await undiciFetch(requestUrl, {
      ...init,
      dispatcher: agent,
      redirect: 'manual',
    } as never);
    return response as unknown as Response;
  };

  return {
    fetch: secureFetch,
    close: async () => { await agent.close(); },
  };
}
