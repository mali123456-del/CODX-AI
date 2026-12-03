import * as cheerio from 'cheerio';
import type { CodxStore, CrawlJobRecord } from '@codx/db';
import {
  SecurityViolationError,
  sha256Hex,
  resolveOutboundTarget,
  type PinnedAddressMap,
  type SsrfValidationOptions,
} from '@codx/shared';
import {
  createFetchImplTransport,
  createSecureTransport,
  type CrawlTransport,
} from './pinned-fetch.js';

export interface CrawledPage {
  url: string;
  title: string;
  text: string;
  contentHash: string;
  depth: number;
  fetchedAt: string;
}

export interface CrawlOptions {
  store: CodxStore;
  tenantId: string;
  projectId?: string | null;
  seedUrl: string;
  allowedDomains?: string[];
  maxDepth?: number;
  maxPages?: number;
  timeoutMs?: number;
  rateLimitMs?: number;
  /** Maximum response body bytes per page. Defaults to 2 MiB. */
  maxBytesPerPage?: number;
  /** Maximum robots.txt body bytes. Defaults to 128 KiB. */
  maxRobotsBytes?: number;
  /** Maximum redirect hops per page. Defaults to 3. */
  maxRedirects?: number;
  /** Cancellation signal checked between requests and passed to the transport. */
  signal?: AbortSignal;
  ssrfOptions?: SsrfValidationOptions;
  /** Test seam: a raw fetch implementation (validated, non-pinned). */
  fetchImpl?: typeof fetch;
  /** Test/production seam: a full transport. Takes precedence over fetchImpl. */
  transport?: CrawlTransport;
  /** Shared pin map; created per job when not provided. */
  pins?: PinnedAddressMap;
}

const CRAWLER_HEADERS: Record<string, string> = {
  'User-Agent': 'CODX-AI-Crawler/1.0 (+https://github.com/mali123456-del/CODX-AI)',
  Accept: 'text/html,text/plain;q=0.9,*/*;q=0.1',
};

function abortIfRequested(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new SecurityViolationError('CRAWL_CANCELLED', 'Crawl job was cancelled');
  }
}

export function isAllowedByRobots(robotsTxt: string, targetPath: string): boolean {
  const groups: Array<{ agents: string[]; rules: Array<{ allow: boolean; path: string }> }> = [];
  let group = { agents: [] as string[], rules: [] as Array<{ allow: boolean; path: string }> };
  groups.push(group);
  let directivesSeen = false;

  for (const rawLine of robotsTxt.split(/\r?\n/)) {
    const line = rawLine.split('#')[0]?.trim() ?? '';
    if (!line) continue;
    const [rawKey, ...rest] = line.split(':');
    const key = rawKey?.trim().toLowerCase();
    const value = rest.join(':').trim();
    if (key === 'user-agent' && value) {
      if (directivesSeen) {
        group = { agents: [], rules: [] };
        groups.push(group);
        directivesSeen = false;
      }
      group.agents.push(value.toLowerCase());
    } else if ((key === 'allow' || key === 'disallow') && value && group.agents.length > 0) {
      group.rules.push({ allow: key === 'allow', path: value });
      directivesSeen = true;
    }
  }

  const crawlerAgent = 'codx-ai-crawler';
  const matching = groups.filter((candidate) => candidate.agents.some((agent) =>
    agent === '*' || crawlerAgent.includes(agent),
  ));
  if (matching.length === 0) return true;
  const specificity = Math.max(...matching.flatMap((candidate) => candidate.agents
    .filter((agent) => agent !== '*' && crawlerAgent.includes(agent))
    .map((agent) => agent.length)), 0);
  const applicableRules = matching
    .filter((candidate) => specificity === 0
      ? candidate.agents.includes('*')
      : candidate.agents.some((agent) => agent.length === specificity && crawlerAgent.includes(agent)))
    .flatMap((candidate) => candidate.rules);

  const matchingRules = applicableRules.filter((rule) => {
    const anchored = rule.path.endsWith('$');
    const pattern = anchored ? rule.path.slice(0, -1) : rule.path;
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*');
    return new RegExp(`^${escaped}${anchored ? '$' : '.*$'}`).test(targetPath);
  });
  if (matchingRules.length === 0) return true;
  const mostSpecific = Math.max(...matchingRules.map((rule) => rule.path.replace(/\*|\$$/g, '').length));
  const winners = matchingRules.filter((rule) => rule.path.replace(/\*|\$$/g, '').length === mostSpecific);
  return winners.some((rule) => rule.allow);
}

/**
 * Fetch a URL with per-hop SSRF revalidation.
 *
 * Each hop is validated by the transport (scheme, allowlist, DNS answers,
 * private/reserved blocks) before any request is made, so a redirect cannot
 * move the crawl into an internal network. With the default secure transport,
 * the validated addresses are also the only addresses the socket may connect
 * to, which closes the DNS-rebinding window between validation and connection.
 */
async function fetchWithRedirectValidation(
  transport: CrawlTransport,
  rawUrl: string,
  ssrfOptions: SsrfValidationOptions,
  maxRedirects: number,
  signal: AbortSignal | undefined,
  maxBodyBytes: number,
): Promise<{ url: string; status: number; contentType: string; body: string }> {
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    abortIfRequested(signal);
    // Validate before dispatching so a private redirect never reaches the wire.
    await resolveOutboundTarget(currentUrl, ssrfOptions);
    const outcome = await transport.fetch(currentUrl, { signal, maxBodyBytes });
    if (outcome.status >= 300 && outcome.status < 400) {
      if (hop === maxRedirects) {
        throw new SecurityViolationError(
          'CRAWL_TOO_MANY_REDIRECTS',
          `Exceeded ${maxRedirects} redirect hops for ${rawUrl}`,
        );
      }
      if (!outcome.location) {
        throw new SecurityViolationError('CRAWL_INVALID_REDIRECT', 'Redirect response missing Location header');
      }
      currentUrl = new URL(outcome.location, outcome.requestedUrl).toString();
      continue;
    }
    return {
      url: outcome.requestedUrl,
      status: outcome.status,
      contentType: outcome.contentType,
      body: new TextDecoder('utf-8', { fatal: false }).decode(outcome.body),
    };
  }
  throw new SecurityViolationError('CRAWL_TOO_MANY_REDIRECTS', 'Too many HTTP redirects');
}

export async function runSecureCrawlJob(options: CrawlOptions): Promise<CrawlJobRecord> {
  const maxDepth = Math.min(3, Math.max(0, options.maxDepth ?? 1));
  const maxPages = Math.min(25, Math.max(1, options.maxPages ?? 5));
  const timeoutMs = options.timeoutMs ?? 8000;
  const maxRedirects = Math.min(5, Math.max(0, options.maxRedirects ?? 3));
  const maxBytesPerPage = Math.max(1024, Math.min(8 * 1024 * 1024, options.maxBytesPerPage ?? 2 * 1024 * 1024));
  const maxRobotsBytes = Math.max(1024, Math.min(512 * 1024, options.maxRobotsBytes ?? 128 * 1024));
  const pins = options.pins ?? new Map<string, string[]>();

  const seedTarget = await resolveOutboundTarget(options.seedUrl, options.ssrfOptions);
  const allowedDomains =
    options.allowedDomains && options.allowedDomains.length > 0
      ? options.allowedDomains
      : [seedTarget.url.hostname];

  const ssrfOpts: SsrfValidationOptions = {
    ...options.ssrfOptions,
    allowedDomains,
    pinMap: pins,
  };

  // Record the seed's validated addresses so the transport can pin them.
  pins.set(seedTarget.url.hostname.toLowerCase(), [...seedTarget.addresses]);

  const transport: CrawlTransport =
    options.transport ??
    (options.fetchImpl
      ? createFetchImplTransport(options.fetchImpl, {
          ssrf: ssrfOpts,
          headers: CRAWLER_HEADERS,
          timeoutMs,
          maxBodyBytes: maxBytesPerPage,
        })
      : createSecureTransport({
          ssrf: ssrfOpts,
          headers: CRAWLER_HEADERS,
          connectTimeoutMs: timeoutMs,
          maxBodyBytes: maxBytesPerPage,
          pins,
        }));

  const job = await options.store.createCrawlJob({
    tenantId: options.tenantId,
    projectId: options.projectId ?? null,
    seedUrl: seedTarget.url.toString(),
    allowedDomains,
    maxDepth,
    maxPages,
  });

  await options.store.updateCrawlJob(options.tenantId, job.id, { status: 'running' });

  const visitedUrls = new Set<string>();
  const seenHashes = new Set<string>();
  const robotsCache = new Map<string, string | null>();
  const errors: Array<{ url: string; message: string; at: string }> = [];
  const queue: Array<{ url: string; depth: number }> = [{ url: seedTarget.url.toString(), depth: 0 }];
  const pages: CrawledPage[] = [];
  let requestsIssued = 0;

  const fetchRobots = async (origin: string): Promise<string | null> => {
    try {
      const robots = await fetchWithRedirectValidation(
        transport,
        `${origin}/robots.txt`,
        ssrfOpts,
        1,
        options.signal,
        maxRobotsBytes,
      );
      if (robots.status === 404) return '';
      if (robots.status >= 400 && robots.status !== 404) {
        throw new SecurityViolationError(
          'CRAWL_ROBOTS_UNAVAILABLE',
          `Could not read robots.txt (HTTP ${robots.status}); refusing to crawl this host`,
        );
      }
      return robots.body;
    } catch (err) {
      // Fail closed: an unreachable/invalid robots.txt means no crawling.
      if (err instanceof SecurityViolationError && err.code === 'CRAWL_ROBOTS_UNAVAILABLE') throw err;
      const message = (err as Error).message;
      if (/HTTP 40[13]|unauthorized/i.test(message)) {
        throw new SecurityViolationError(
          'CRAWL_ROBOTS_UNAVAILABLE',
          `Could not read robots.txt for ${origin}; refusing to crawl this host`,
        );
      }
      throw err;
    }
  };

  try {
    while (queue.length > 0 && pages.length < maxPages) {
      abortIfRequested(options.signal);
      const next = queue.shift()!;
      const normalized = next.url.replace(/#.*$/, '');
      if (visitedUrls.has(normalized)) continue;
      visitedUrls.add(normalized);

      const target = await resolveOutboundTarget(normalized, ssrfOpts);
      pins.set(target.url.hostname.toLowerCase(), [...target.addresses]);
      const origin = target.url.origin;

      if (!robotsCache.has(origin)) {
        requestsIssued += 1;
        robotsCache.set(origin, await fetchRobots(origin));
      }
      const robotsTxt = robotsCache.get(origin) ?? '';
      if (robotsTxt && !isAllowedByRobots(robotsTxt, `${target.url.pathname}${target.url.search}`)) {
        continue;
      }

      requestsIssued += 1;
      let fetched: { url: string; status: number; contentType: string; body: string };
      try {
        fetched = await fetchWithRedirectValidation(
          transport,
          normalized,
          ssrfOpts,
          maxRedirects,
          options.signal,
          maxBytesPerPage,
        );
      } catch (err) {
        if (err instanceof SecurityViolationError &&
          (err.code === 'CRAWL_CANCELLED' || err.code.startsWith('SSRF') ||
           err.code === 'CRAWL_TOO_MANY_REDIRECTS' || err.code === 'CRAWL_INVALID_REDIRECT')) {
          throw err;
        }
        if (err instanceof SecurityViolationError && err.code === 'RESPONSE_TOO_LARGE') {
          errors.push({ url: normalized, message: err.message, at: new Date().toISOString() });
          continue;
        }
        errors.push({ url: normalized, message: (err as Error).message, at: new Date().toISOString() });
        continue;
      }
      if (fetched.status < 200 || fetched.status >= 300) continue;

      const contentType = fetched.contentType;
      if (!contentType.includes('text/html') && !contentType.includes('text/plain')) {
        continue;
      }

      const rawBody = fetched.body;
      const $ = cheerio.load(rawBody);
      $('script, style, noscript').remove();
      const finalUrlObj = new URL(fetched.url);
      const title = ($('title').first().text() || finalUrlObj.hostname).trim();
      const text = $('body').text().replace(/\s+/g, ' ').trim();
      const contentHash = sha256Hex(text);

      if (!seenHashes.has(contentHash) && text.length > 0) {
        seenHashes.add(contentHash);
        pages.push({
          url: fetched.url,
          title,
          text: text.slice(0, 20_000),
          contentHash,
          depth: next.depth,
          fetchedAt: new Date().toISOString(),
        });
      }

      if (next.depth < maxDepth) {
        $('a[href]').each((_, el) => {
          const href = $(el).attr('href');
          if (!href) return;
          try {
            const resolved = new URL(href, finalUrlObj);
            if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return;
            const candidate = resolved.toString().replace(/#.*$/, '');
            if (!visitedUrls.has(candidate) && queue.length + pages.length < maxPages * 4) {
              queue.push({ url: candidate, depth: next.depth + 1 });
            }
          } catch {
            // Ignore malformed links
          }
        });
      }

      if (options.rateLimitMs && options.rateLimitMs > 0 && queue.length > 0) {
        await new Promise((r) => setTimeout(r, options.rateLimitMs));
      }
    }

    const updated = await options.store.updateCrawlJob(options.tenantId, job.id, {
      status: 'completed',
      pagesCrawled: pages.length,
      results: pages as unknown as Array<Record<string, unknown>>,
      errors: errors as unknown as Array<Record<string, unknown>>,
      requestsIssued,
      completedAt: new Date().toISOString(),
    });
    return updated!;
  } catch (err) {
    const failed = await options.store.updateCrawlJob(options.tenantId, job.id, {
      status: 'failed',
      pagesCrawled: pages.length,
      results: pages as unknown as Array<Record<string, unknown>>,
      errors: errors as unknown as Array<Record<string, unknown>>,
      requestsIssued,
      errorMessage: (err as Error).message,
      completedAt: new Date().toISOString(),
    });
    throw Object.assign(err as Error, { crawlJob: failed });
  } finally {
    await transport.close().catch(() => undefined);
  }
}

export type { CrawlTransport, FetchOutcome, FetchCallOptions } from './pinned-fetch.js';
export { createSecureTransport, createFetchImplTransport } from './pinned-fetch.js';
