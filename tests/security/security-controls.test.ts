import { describe, expect, it } from 'vitest'
import { validateStructuredCommand } from '@codx/agent'
import {
  assertPathInsideRoot,
  isSensitiveRelativePath,
  SecurityViolationError,
  validateOutboundUrl,
} from '@codx/shared'

describe('security controls', () => {
  it('rejects absolute and traversal paths before tool access', () => {
    expect(() => assertPathInsideRoot('C:/workspace/project', '../outside.txt'))
      .toThrowError(expect.objectContaining({ code: 'PATH_TRAVERSAL' }))
    expect(() => assertPathInsideRoot('C:/workspace/project', 'C:/outside.txt'))
      .toThrowError(expect.objectContaining({ code: 'PATH_TRAVERSAL' }))
  })

  it('blocks sensitive files and dependency/build output from project reads', () => {
    expect(isSensitiveRelativePath('.env')).toBe(true)
    expect(isSensitiveRelativePath('src/credentials.json')).toBe(true)
    expect(isSensitiveRelativePath('node_modules/package/index.js')).toBe(true)
    expect(isSensitiveRelativePath('src/index.ts')).toBe(false)
  })

  it('rejects private URL targets and mixed public/private DNS answers', async () => {
    await expect(validateOutboundUrl('http://127.0.0.1/admin'))
      .rejects.toMatchObject({ code: 'SSRF_PRIVATE_IP' })
    await expect(validateOutboundUrl('https://mixed.example.test/', {
      resolveDns: async () => ['93.184.216.34', '10.2.3.4'],
    })).rejects.toMatchObject({ code: 'SSRF_PRIVATE_IP_RESOLVED' })
  })

  it('blocks arbitrary commands and shell chaining even when the executable is familiar', () => {
    expect(() => validateStructuredCommand('npm', ['install', 'unknown-package']))
      .toThrowError(expect.objectContaining({ code: 'COMMAND_ARGUMENTS_NOT_ALLOWED' }))
    expect(() => validateStructuredCommand('npm', ['test', '&&', 'whoami']))
      .toThrowError(SecurityViolationError)
  })
})
