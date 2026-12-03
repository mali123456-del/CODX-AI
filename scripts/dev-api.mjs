import { spawn } from 'node:child_process'
import console from 'node:console'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const apiDir = path.join(root, 'apps/api')
const compiler = spawn(process.execPath, [
  path.join(root, 'node_modules/typescript/bin/tsc'),
  '-p', 'tsconfig.json', '--watch', '--preserveWatchOutput',
], { cwd: apiDir, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })

let server
let stopping = false
let compilerOutput = ''

function stopServer() {
  if (server && server.exitCode === null) server.kill('SIGTERM')
}

function onCompilerOutput(chunk, stream) {
  const text = chunk.toString()
  stream.write(text)
  compilerOutput = `${compilerOutput}${text}`.slice(-4096)

  if (/Starting incremental compilation/i.test(compilerOutput)) stopServer()
  if (/Found 0 errors?\./i.test(compilerOutput) && !stopping) {
    stopServer()
    const waitForOldServer = server && server.exitCode === null
      ? new Promise((resolve) => server.once('exit', resolve))
      : Promise.resolve()
    void waitForOldServer.then(() => {
      if (stopping || compiler.exitCode !== null) return
      server = spawn(process.execPath, ['dist/server.js'], {
        cwd: apiDir,
        env: process.env,
        stdio: 'inherit',
        windowsHide: true,
      })
      server.once('error', (error) => {
        console.error('[CODX dev:api] Could not start compiled API:', error)
        void shutdown(1)
      })
      server.once('exit', (code, signal) => {
        if (!stopping) {
          console.error(`[CODX dev:api] API exited (${signal ?? code ?? 'unknown'}).`)
          void shutdown(code && code > 0 ? code : 1)
        }
      })
    })
    compilerOutput = ''
  }
}

compiler.stdout.on('data', (chunk) => onCompilerOutput(chunk, process.stdout))
compiler.stderr.on('data', (chunk) => onCompilerOutput(chunk, process.stderr))
compiler.once('error', (error) => {
  console.error('[CODX dev:api] Could not start TypeScript watch:', error)
  void shutdown(1)
})
compiler.once('exit', (code, signal) => {
  if (!stopping) {
    console.error(`[CODX dev:api] TypeScript watcher exited (${signal ?? code ?? 'unknown'}).`)
    void shutdown(code && code > 0 ? code : 1)
  }
})

async function shutdown(code = 0) {
  if (stopping) return
  stopping = true
  stopServer()
  if (compiler.exitCode === null) compiler.kill('SIGTERM')
  await Promise.all([
    compiler.exitCode === null ? new Promise((resolve) => compiler.once('exit', resolve)) : Promise.resolve(),
    server && server.exitCode === null ? new Promise((resolve) => server.once('exit', resolve)) : Promise.resolve(),
  ])
  process.exit(code)
}

process.once('SIGINT', () => void shutdown(130))
process.once('SIGTERM', () => void shutdown(143))
