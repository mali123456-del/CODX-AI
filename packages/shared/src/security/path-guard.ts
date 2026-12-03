import fs from 'node:fs/promises';
import path from 'node:path';
import { SecurityViolationError } from '../errors.js';

export const SENSITIVE_PATH_PATTERNS: RegExp[] = [
  /(^|\/)\.env($|\.)/i,
  /(^|\/)\.git(\/|$)/i,
  /\.pem$/i,
  /\.key$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /id_rsa/i,
  /id_ed25519/i,
  /credentials(\.json)?$/i,
  /\.npmrc$/i,
  /\.pypirc$/i,
  /secrets?\.(json|ya?ml|toml)$/i,
];

export const EXCLUDED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'out',
  'target',
  '.next',
  '.nuxt',
  '.cache',
  '__pycache__',
  '.venv',
  'venv',
  'coverage',
]);

export function normalizePosix(relPath: string): string {
  return relPath.replace(/\\/g, '/').replace(/^\/+/, '');
}

export function isSensitiveRelativePath(relPath: string): boolean {
  const posix = normalizePosix(relPath);
  if (SENSITIVE_PATH_PATTERNS.some((rx) => rx.test(posix))) {
    return true;
  }
  const segments = posix.split('/');
  return segments.some((seg) => EXCLUDED_DIRS.has(seg));
}

export function assertPathInsideRoot(projectRoot: string, targetRelativePath: string): string {
  if (!targetRelativePath || targetRelativePath.includes('\0')) {
    throw new SecurityViolationError('PATH_INVALID', 'Invalid file path');
  }
  if (path.isAbsolute(targetRelativePath)) {
    throw new SecurityViolationError('PATH_TRAVERSAL', 'Absolute paths are not permitted inside project workspace');
  }
  const resolvedRoot = path.resolve(projectRoot);
  const resolvedTarget = path.resolve(resolvedRoot, targetRelativePath);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new SecurityViolationError('PATH_TRAVERSAL', `Path escapes project root: ${targetRelativePath}`);
  }
  return resolvedTarget;
}

export async function assertSafeExistingPath(
  projectRoot: string,
  targetRelativePath: string,
  options: { allowSensitive?: boolean } = {},
): Promise<string> {
  const candidate = assertPathInsideRoot(projectRoot, targetRelativePath);
  if (!options.allowSensitive && isSensitiveRelativePath(targetRelativePath)) {
    throw new SecurityViolationError('SENSITIVE_PATH_BLOCKED', `Access to sensitive path blocked: ${targetRelativePath}`);
  }
  const realRoot = await fs.realpath(projectRoot);
  const realTarget = await fs.realpath(candidate);
  const rel = path.relative(realRoot, realTarget);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new SecurityViolationError('SYMLINK_ESCAPE', `Symlink escapes project root: ${targetRelativePath}`);
  }
  return realTarget;
}

export async function assertSafeWritePath(
  projectRoot: string,
  targetRelativePath: string,
): Promise<string> {
  const candidate = assertPathInsideRoot(projectRoot, targetRelativePath);
  if (isSensitiveRelativePath(targetRelativePath)) {
    throw new SecurityViolationError('SENSITIVE_PATH_BLOCKED', `Modifying sensitive path blocked: ${targetRelativePath}`);
  }
  const realRoot = await fs.realpath(projectRoot);
  // Walk up to deepest existing parent to verify no symlink escape along parent chain
  let probe = path.dirname(candidate);
  while (true) {
    try {
      const realProbe = await fs.realpath(probe);
      const rel = path.relative(realRoot, realProbe);
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        throw new SecurityViolationError('SYMLINK_ESCAPE', `Parent directory symlink escapes project root: ${targetRelativePath}`);
      }
      break;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        const parent = path.dirname(probe);
        if (parent === probe) break;
        probe = parent;
        continue;
      }
      throw err;
    }
  }
  return candidate;
}

export function detectSecretsInText(content: string): Array<{ type: string; line: number; preview: string }> {
  const findings: Array<{ type: string; line: number; preview: string }> = [];
  const rules: Array<{ type: string; regex: RegExp }> = [
    { type: 'private_key', regex: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
    { type: 'aws_access_key', regex: /\bAKIA[0-9A-Z]{16}\b/ },
    { type: 'github_token', regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/ },
    { type: 'openai_key', regex: /\bsk-[A-Za-z0-9_-]{20,}\b/ },
    { type: 'anthropic_key', regex: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/ },
    { type: 'gemini_key', regex: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  ];
  const lines = content.split(/\r?\n/);
  lines.forEach((lineText, idx) => {
    for (const rule of rules) {
      const match = lineText.match(rule.regex);
      if (match) {
        findings.push({
          type: rule.type,
          line: idx + 1,
          preview: `${match[0].slice(0, 6)}...[REDACTED]`,
        });
      }
    }
  });
  return findings;
}
