import fs from 'node:fs/promises';
import path from 'node:path';
import { EXCLUDED_DIRS, isSensitiveRelativePath, normalizePosix, sha256Hex } from '@codx/shared';

export interface ScannedFile {
  relativePath: string;
  language: string;
  sizeBytes: number;
  sha256: string;
  mtimeMs: number;
  category: 'source' | 'test' | 'config' | 'doc' | 'route' | 'component' | 'service' | 'model' | 'other';
}

export interface RepositoryScanResult {
  rootPath: string;
  scannedAt: string;
  files: ScannedFile[];
  languages: Record<string, number>;
  frameworks: string[];
  entryPoints: string[];
  buildScripts: Record<string, string>;
  dependencies: string[];
  excludedSensitiveCount: number;
}

const EXT_TO_LANG: Record<string, string> = {
  '.ts': 'typescript',
  '.tsx': 'tsx',
  '.js': 'javascript',
  '.jsx': 'jsx',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.py': 'python',
  '.rs': 'rust',
  '.go': 'go',
  '.sql': 'sql',
  '.json': 'json',
  '.yaml': 'yaml',
  '.yml': 'yaml',
  '.toml': 'toml',
  '.md': 'markdown',
  '.css': 'css',
  '.html': 'html',
  '.sh': 'shell',
};

function classifyFile(relPath: string): ScannedFile['category'] {
  const lower = relPath.toLowerCase();
  if (/\.(test|spec)\.(ts|tsx|js|jsx|py|rs)$/.test(lower) || lower.startsWith('tests/') || lower.includes('/__tests__/')) {
    return 'test';
  }
  if (/route|router|controller|endpoint/.test(lower)) return 'route';
  if (/component|pages\/|views\//.test(lower)) return 'component';
  if (/service|orchestrator|engine|adapter/.test(lower)) return 'service';
  if (/schema|model|entity|migration/.test(lower)) return 'model';
  if (/\.(md|mdx|txt)$/.test(lower)) return 'doc';
  if (/(package\.json|tsconfig.*\.json|cargo\.toml|pyproject\.toml|\.ya?ml|\.toml)$/i.test(lower)) return 'config';
  if (/\.(ts|tsx|js|jsx|py|rs|go|sql)$/.test(lower)) return 'source';
  return 'other';
}

function parseGitignore(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#') && !l.startsWith('!'));
}

function matchesGitignore(relPath: string, patterns: string[]): boolean {
  for (const pat of patterns) {
    const clean = pat.replace(/\/+$/, '').replace(/^\.\//, '');
    if (!clean) continue;
    if (clean.startsWith('*.')) {
      if (relPath.endsWith(clean.slice(1))) return true;
    } else if (relPath === clean || relPath.startsWith(`${clean}/`) || relPath.split('/').includes(clean)) {
      return true;
    }
  }
  return false;
}

export async function scanRepository(
  rootPath: string,
  options: { maxFiles?: number; maxFileSizeBytes?: number } = {},
): Promise<RepositoryScanResult> {
  const maxFiles = options.maxFiles ?? 2500;
  const maxFileSizeBytes = options.maxFileSizeBytes ?? 512 * 1024;
  const realRoot = await fs.realpath(rootPath);

  let gitignorePatterns: string[] = [];
  try {
    const rawGi = await fs.readFile(path.join(realRoot, '.gitignore'), 'utf8');
    gitignorePatterns = parseGitignore(rawGi);
  } catch {
    // No .gitignore present
  }

  const files: ScannedFile[] = [];
  const languages: Record<string, number> = {};
  let excludedSensitiveCount = 0;

  async function walk(currentDir: string): Promise<void> {
    if (files.length >= maxFiles) return;
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (files.length >= maxFiles) break;
      const fullPath = path.join(currentDir, entry.name);
      const relPosix = normalizePosix(path.relative(realRoot, fullPath));

      if (entry.isSymbolicLink()) {
        // Skip symlinks pointing outside root
        try {
          const target = await fs.realpath(fullPath);
          const relTarget = path.relative(realRoot, target);
          if (relTarget.startsWith('..') || path.isAbsolute(relTarget)) {
            excludedSensitiveCount++;
            continue;
          }
        } catch {
          continue;
        }
      }

      if (entry.isDirectory()) {
        if (EXCLUDED_DIRS.has(entry.name) || matchesGitignore(relPosix, gitignorePatterns)) {
          continue;
        }
        await walk(fullPath);
        continue;
      }

      if (!entry.isFile()) continue;

      if (isSensitiveRelativePath(relPosix)) {
        excludedSensitiveCount++;
        continue;
      }
      if (matchesGitignore(relPosix, gitignorePatterns)) {
        continue;
      }

      const stat = await fs.stat(fullPath);
      if (stat.size > maxFileSizeBytes) continue;

      const buf = await fs.readFile(fullPath);
      const ext = path.extname(entry.name).toLowerCase();
      const language = EXT_TO_LANG[ext] ?? 'text';
      languages[language] = (languages[language] ?? 0) + 1;

      files.push({
        relativePath: relPosix,
        language,
        sizeBytes: stat.size,
        sha256: sha256Hex(buf),
        mtimeMs: stat.mtimeMs,
        category: classifyFile(relPosix),
      });
    }
  }

  await walk(realRoot);

  const frameworks = new Set<string>();
  const entryPoints: string[] = [];
  const buildScripts: Record<string, string> = {};
  const dependencies = new Set<string>();

  for (const f of files) {
    if (/^(src\/)?(index|main|app|server)\.(ts|tsx|js|jsx|py|rs)$/.test(f.relativePath) ||
        /\/(src\/)?(index|main|app|server)\.(ts|tsx|js|jsx|py|rs)$/.test(f.relativePath)) {
      entryPoints.push(f.relativePath);
    }
    if (f.relativePath.endsWith('package.json')) {
      try {
        const raw = await fs.readFile(path.join(realRoot, f.relativePath), 'utf8');
        const pkg = JSON.parse(raw) as {
          scripts?: Record<string, string>;
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        for (const [k, v] of Object.entries(pkg.scripts ?? {})) {
          buildScripts[`${f.relativePath}:${k}`] = v;
        }
        for (const dep of [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})]) {
          dependencies.add(dep);
          if (dep === 'react') frameworks.add('React');
          if (dep === 'express') frameworks.add('Express');
          if (dep === 'vite') frameworks.add('Vite');
          if (dep === 'next') frameworks.add('Next.js');
          if (dep === 'vitest') frameworks.add('Vitest');
          if (dep === 'drizzle-orm') frameworks.add('Drizzle ORM');
          if (dep === '@tauri-apps/api') frameworks.add('Tauri');
        }
      } catch {
        // Ignore malformed package.json
      }
    }
    if (f.relativePath.endsWith('Cargo.toml')) {
      frameworks.add('Rust / Cargo');
    }
    if (f.relativePath.endsWith('pyproject.toml') || f.relativePath.endsWith('requirements.txt')) {
      frameworks.add('Python');
    }
  }

  return {
    rootPath: realRoot,
    scannedAt: new Date().toISOString(),
    files,
    languages,
    frameworks: Array.from(frameworks),
    entryPoints,
    buildScripts,
    dependencies: Array.from(dependencies),
    excludedSensitiveCount,
  };
}
