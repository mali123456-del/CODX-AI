import { describe, expect, it } from 'vitest'
import { SecurityViolationError } from '@codx/shared'
import { validateStructuredCommand } from '@codx/agent'

describe('agent command execution policy', () => {
  it('allows only exact project verification scripts and read-only Git summaries', () => {
    expect(() => validateStructuredCommand('npm', ['test'])).not.toThrow()
    expect(() => validateStructuredCommand('npm.cmd', ['run', 'typecheck'])).not.toThrow()
    expect(() => validateStructuredCommand('git', ['status', '--short'])).not.toThrow()
    expect(() => validateStructuredCommand('git', ['diff', '--stat'])).not.toThrow()
  })

  it.each([
    ['node', ['-e', 'process.exit(0)']],
    ['npx', ['some-package']],
    ['npm', ['install', 'unknown-package']],
    ['npm', ['run', 'arbitrary-script']],
    ['npm', ['test', '--', '--runInBand']],
    ['git', ['push']],
    ['git', ['-c', 'core.pager=some-command', 'status']],
    ['npm', ['test', '&&', 'whoami']],
  ])('blocks unapproved command form %s %j', (command, args) => {
    try {
      validateStructuredCommand(command, args)
      throw new Error('Expected command policy to reject this input')
    } catch (error) {
      expect(error).toBeInstanceOf(SecurityViolationError)
    }
  })
})
