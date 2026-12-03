import { expect, test } from '@playwright/test'
import { createServer as createHttpServer, type Server } from 'node:http'
import { Buffer } from 'node:buffer'
import net from 'node:net'
import { resolve } from 'node:path'
import { createServer as createViteServer, type ViteDevServer } from 'vite'
import { createCodxStore } from '@codx/db'
import { createCodxApp } from '../../apps/api/dist/app.js'
import type { ProviderAdapter } from '@codx/providers'

let apiServer: Server
let viteServer: ViteDevServer
let store: Awaited<ReturnType<typeof createCodxStore>>
let baseURL: string
let lastMockPrompt = ''

async function freePort(): Promise<number> {
  const server = net.createServer()
  await new Promise<void>((resolveListen, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolveListen))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Failed to reserve an ephemeral port')
  await new Promise<void>((resolveClose, reject) => server.close(error => error ? reject(error) : resolveClose()))
  return address.port
}

test.beforeAll(async () => {
  const apiPort = await freePort()
  const webPort = await freePort()
  const apiOrigin = `http://127.0.0.1:${apiPort}`
  baseURL = `http://127.0.0.1:${webPort}`
  process.env.NODE_ENV = 'test'
  process.env.CODX_API_PROXY_TARGET = apiOrigin
  store = await createCodxStore({ dbMode: 'sqlite', sqlitePath: ':memory:', nodeEnv: 'test' })
  const adapter: ProviderAdapter = {
    provider: 'gemini',
    displayName: 'E2E deterministic mock',
    async discoverModels() {
      return [{ provider: 'gemini', modelId: 'e2e-chat', displayName: 'E2E Mock Chat', available: true, enabled: false,
        supportsTools: false, supportsStreaming: true, supportsImages: false, supportsFiles: false, supportsStructuredOutput: false }]
    },
    async generate() {
      return { provider: 'gemini', modelId: 'e2e-chat', content: 'Mock response from the local E2E adapter.', toolCalls: [], finishReason: 'stop', usage: { inputTokens: 2, outputTokens: 7, totalTokens: 9 } }
    },
    async *stream(request) {
      lastMockPrompt = `${request.systemPrompt ?? ''}\n${request.messages.map(message => message.content).join('\n')}`
      yield { type: 'text_delta', textDelta: 'Mock response from the local E2E adapter.' }
      yield { type: 'usage', usage: { inputTokens: 2, outputTokens: 7, totalTokens: 9 } }
    },
  }
  const app = createCodxApp({ store, encryptionKey: 'e2e-only-encryption-key-not-for-production', corsOrigin: baseURL,
    disableRateLimit: true, providerAdapterResolver: () => adapter })
  apiServer = createHttpServer(app)
  await new Promise<void>((resolveListen, reject) => apiServer.once('error', reject).listen(apiPort, '127.0.0.1', resolveListen))
  viteServer = await createViteServer({
    configFile: resolve('apps/web/vite.config.ts'),
    root: resolve('apps/web'),
    server: { host: '127.0.0.1', port: webPort, strictPort: true },
  })
  await viteServer.listen()
}, 30_000)

test.afterAll(async () => {
  if (viteServer) await viteServer.close()
  if (apiServer?.listening) await new Promise<void>((resolveClose, reject) => apiServer.close(error => error ? reject(error) : resolveClose()))
  if (store) await store.close()
}, 15_000)

test('registers, signs in, creates a project, and navigates to a conversation', async ({ page }) => {
  const consoleErrors: string[] = []
  const failedRequests: string[] = []
  page.on('console', message => {
    const location = message.location().url
    const expectedUnauthenticatedSessionCheck = location.endsWith('/api/v1/auth/me') && message.text().includes('401')
    if (message.type() === 'error' && !expectedUnauthenticatedSessionCheck) {
      consoleErrors.push(`${message.text()} (${location})`)
    }
  })
  page.on('requestfailed', request => {
    failedRequests.push(`${request.method()} ${request.url()}: ${request.failure()?.errorText ?? 'failed'}`)
  })
  page.on('response', response => {
    const expectedUnauthenticatedSessionCheck = response.status() === 401 && response.url().endsWith('/api/v1/auth/me')
    if (response.status() >= 400 && !expectedUnauthenticatedSessionCheck) {
      failedRequests.push(`${response.status()} ${response.request().method()} ${response.url()}`)
    }
  })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${baseURL}/login`)
  const manifestResponse = await page.request.get(`${baseURL}/manifest.webmanifest`)
  expect(manifestResponse.ok()).toBe(true)
  const manifest = await manifestResponse.json()
  expect(manifest.name).toBe('CODX AI — Code Beyond Limits')
  expect(manifest.display).toBe('standalone')
  const workerResponse = await page.request.get(`${baseURL}/sw.js`)
  expect(workerResponse.ok()).toBe(true)
  expect(await workerResponse.text()).toContain("url.pathname.startsWith('/api/')")
  const iconResponse = await page.request.get(`${baseURL}/logo-icon.svg`)
  expect(iconResponse.ok()).toBe(true)
  await page.getByRole('button', { name: 'Create Account' }).click()
  const email = `browser-${Date.now()}@example.test`
  await page.getByLabel('Display Name').fill('Browser Tester')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('a-test-password-with-12-chars')
  await page.getByRole('button', { name: 'Create Account', exact: true }).last().click()
  await expect(page.getByRole('heading', { name: /Welcome back, Browser Tester/ })).toBeVisible()
  await expect(page.getByText('Connected', { exact: true })).toBeVisible()
  await page.screenshot({ path: 'test-results/codx-dashboard-mobile.png', fullPage: true })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.screenshot({ path: 'test-results/codx-dashboard-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })

  await page.getByRole('link', { name: 'Models & Providers', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Models & Providers' })).toBeVisible()
  await expect(page.getByText(/Candidate/)).toHaveCount(0)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.screenshot({ path: 'test-results/codx-models-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByLabel('API Key').fill('fake-e2e-key-not-a-real-secret')
  await page.getByRole('button', { name: 'Save Key & Discover Models' }).click()
  await expect(page.getByText('E2E Mock Chat')).toBeVisible()
  await page.getByRole('button', { name: 'Enable', exact: true }).click()
  await expect(page.getByRole('button', { name: '✓ Enabled' })).toBeVisible()

  await page.getByRole('link', { name: 'Projects', exact: true }).click()
  const newProjectButton = page.getByRole('button', { name: '+ New Project' })
  await newProjectButton.click()
  const projectDialog = page.getByRole('dialog', { name: 'New Project' })
  await expect(projectDialog).toBeVisible()
  await expect(page.getByLabel('Name', { exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(projectDialog).toBeHidden()
  await expect(newProjectButton).toBeFocused()
  await newProjectButton.click()
  await page.getByLabel('Name', { exact: true }).fill('Browser Project')
  await page.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Browser Project' })).toBeVisible()

  await page.getByRole('link', { name: 'Workspace', exact: true }).click()
  await page.getByLabel('Select model').selectOption('gemini:e2e-chat')
  await page.getByRole('button', { name: 'New conversation' }).last().click()
  await expect(page.getByText('New conversation', { exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Rename New conversation' }).click()
  await page.getByLabel('Conversation title').fill('Phase 2 E2E Chat')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByLabel('Search conversations').fill('Phase 2')
  await expect(page.getByRole('button', { name: /^Phase 2 E2E Chat/ })).toBeVisible()
  await page.getByLabel('Choose a text attachment').setInputFiles({
    name: 'fixture-notes.md', mimeType: 'text/markdown', buffer: Buffer.from('E2E attachment context marker.'),
  })
  await expect(page.getByText('fixture-notes.md')).toBeVisible()
  await page.getByPlaceholder(/Ask a question/).fill('Reply with a short test response')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect(page.getByText('Mock response from the local E2E adapter.')).toBeVisible()
  expect(lastMockPrompt).toContain('E2E attachment context marker.')

  await page.getByRole('button', { name: 'Logout' }).click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('a-test-password-with-12-chars')
  await page.locator('form').getByRole('button', { name: 'Sign In', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Projects', exact: true })).toBeVisible()

  expect(consoleErrors, `Browser console errors: ${JSON.stringify(consoleErrors)}`).toEqual([])
  expect(failedRequests, `Failed requests: ${JSON.stringify(failedRequests)}`).toEqual([])
})
