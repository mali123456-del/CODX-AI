import { spawn } from 'node:child_process'
import console from 'node:console'
import path from 'node:path'
import process from 'node:process'
import { clearTimeout, setTimeout } from 'node:timers'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const tasks = [
  ...['shared', 'db', 'codebase', 'knowledge', 'providers', 'agent'].map((name) => ({
    name: `@codx/${name}`,
    cwd: path.join(root, 'packages', name),
    command: process.execPath,
    args: [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', 'tsconfig.json', '--watch', '--preserveWatchOutput'],
  })),
  {
    name: 'api',
    cwd: root,
    command: process.execPath,
    args: [path.join(root, 'scripts/dev-api.mjs')],
  },
  {
    name: 'web',
    cwd: path.join(root, 'apps/web'),
    command: process.execPath,
    args: [path.join(root, 'node_modules/vite/bin/vite.js'), '--host', process.env.HOST ?? '127.0.0.1'],
  },
]

const children = new Map()
let shuttingDown = false

function shutdown(code = 0) {
  if (shuttingDown) return
  shuttingDown = true
  for (const child of children.values()) {
    if (child.exitCode === null) child.kill('SIGTERM')
  }
  const deadline = setTimeout(() => {
    for (const child of children.values()) {
      if (child.exitCode === null) child.kill('SIGKILL')
    }
  }, 5000)
  deadline.unref()
  Promise.all([...children.values()].map((child) => new Promise((resolve) => {
    if (child.exitCode !== null) return resolve()
    child.once('exit', resolve)
  }))).finally(() => {
    clearTimeout(deadline)
    process.exit(code)
  })
}

for (const task of tasks) {
  const child = spawn(task.command, task.args, {
    cwd: task.cwd,
    env: { ...process.env, CODX_API_PROXY_TARGET: process.env.CODX_API_PROXY_TARGET ?? 'http://127.0.0.1:3001' },
    stdio: 'inherit',
    windowsHide: true,
  })
  children.set(task.name, child)
  child.once('error', (error) => {
    console.error(`[CODX dev] ${task.name} failed to start:`, error)
    shutdown(1)
  })
  child.once('exit', (code, signal) => {
    if (!shuttingDown) {
      console.error(`[CODX dev] ${task.name} exited (${signal ?? code ?? 'unknown'}); stopping the other service.`)
      shutdown(code && code > 0 ? code : 1)
    }
  })
}

process.once('SIGINT', () => shutdown(130))
process.once('SIGTERM', () => shutdown(143))
