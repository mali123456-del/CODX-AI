import { defineConfig, devices } from '@playwright/test'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'

const workspaceBrowserCache = resolve('node_modules/.cache/ms-playwright')
const runId = process.env.PLAYWRIGHT_RUN_ID ?? new Date().toISOString().replace(/[:.]/g, '-')
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(workspaceBrowserCache)) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = workspaceBrowserCache
}

export default defineConfig({
  testDir: './tests/e2e',
  outputDir: `./test-results/playwright-e2e/${runId}`,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    trace: 'retain-on-failure',
  },
})
