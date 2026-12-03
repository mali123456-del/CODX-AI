import { describe, expect, it, vi } from 'vitest'
import { runSecureCrawlJob } from '@codx/knowledge'
import type { CodxStore } from '@codx/db'
import { isPrivateOrReservedIp, validateOutboundUrl } from '@codx/shared'

function crawlStore() {
  const createCrawlJob = vi.fn(async (input: Record<string, unknown>) => ({
    id: 'crawl-fixture', status: 'queued', pagesCrawled: 0, ...input,
  }))
  const updateCrawlJob = vi.fn(async (_tenantId: string, _jobId: string, patch: Record<string, unknown>) => ({
    id: 'crawl-fixture', ...patch,
  }))
  return { store: { createCrawlJob, updateCrawlJob } as unknown as CodxStore, createCrawlJob, updateCrawlJob }
}

describe('crawler SSRF and robots boundaries', () => {
  it.each([
    '127.0.0.1', '10.0.0.4', '172.20.1.1', '192.168.1.2', '169.254.169.254',
    '::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1',
  ])('classifies %s as private or reserved', (ip) => {
    expect(isPrivateOrReservedIp(ip)).toBe(true)
  })

  it('rejects private addresses, unsafe schemes, credentials and private DNS answers', async () => {
    await expect(validateOutboundUrl('http://127.0.0.1/admin')).rejects.toMatchObject({ code: 'SSRF_PRIVATE_IP' })
    await expect(validateOutboundUrl('file:///etc/passwd')).rejects.toMatchObject({ code: 'SSRF_BLOCKED_SCHEME' })
    await expect(validateOutboundUrl('https://user:pass@example.test/')).rejects.toMatchObject({ code: 'SSRF_CREDENTIALS_IN_URL' })
    await expect(validateOutboundUrl('https://rebind.example.test/', {
      resolveDns: async () => ['93.184.216.34', '10.1.2.3'],
    })).rejects.toMatchObject({ code: 'SSRF_PRIVATE_IP_RESOLVED' })
  })

  it('does not request a private seed URL', async () => {
    const { store, createCrawlJob } = crawlStore()
    const fetchImpl = vi.fn<typeof fetch>()
    await expect(runSecureCrawlJob({
      store, tenantId: 'tenant-fixture', seedUrl: 'http://127.0.0.1/admin', fetchImpl,
    })).rejects.toThrow(/Blocked private or reserved IP/)
    expect(createCrawlJob).not.toHaveBeenCalled()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('validates every redirect before making the redirected request', async () => {
    const { store, updateCrawlJob } = crawlStore()
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 404 })) // robots.txt missing
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/admin' } }))
    await expect(runSecureCrawlJob({
      store,
      tenantId: 'tenant-fixture',
      seedUrl: 'https://example.test/start',
      allowedDomains: ['example.test'],
      ssrfOptions: { resolveDns: async () => ['93.184.216.34'] },
      fetchImpl,
    })).rejects.toThrow(/Domain not in allowlist: 127\.0\.0\.1/)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(updateCrawlJob).toHaveBeenLastCalledWith('tenant-fixture', 'crawl-fixture', expect.objectContaining({ status: 'failed' }))
  })

  it('honors wildcard robots disallow rules with a more specific allow exception', async () => {
    const { store } = crawlStore()
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('User-agent: *\nDisallow: /private\nAllow: /private/public\n', { status: 200 }))
      .mockResolvedValueOnce(new Response('<html><title>Public</title><body>allowed fixture</body></html>', {
        status: 200, headers: { 'content-type': 'text/html' },
      }))
    const job = await runSecureCrawlJob({
      store,
      tenantId: 'tenant-fixture',
      seedUrl: 'https://example.test/private/public/page',
      allowedDomains: ['example.test'],
      ssrfOptions: { resolveDns: async () => ['93.184.216.34'] },
      fetchImpl,
    })
    expect(job.status).toBe('completed')
    expect(job.pagesCrawled).toBe(1)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('fails closed when robots.txt cannot be fetched', async () => {
    const { store, updateCrawlJob } = crawlStore()
    const fetchImpl: typeof fetch = async () => { throw new Error('fixture network failure') }
    await expect(runSecureCrawlJob({
      store,
      tenantId: 'tenant-fixture',
      seedUrl: 'https://example.test/page',
      allowedDomains: ['example.test'],
      ssrfOptions: { resolveDns: async () => ['93.184.216.34'] },
      fetchImpl,
    })).rejects.toThrow('fixture network failure')
    expect(updateCrawlJob).toHaveBeenLastCalledWith('tenant-fixture', 'crawl-fixture', expect.objectContaining({ status: 'failed' }))
  })
})
