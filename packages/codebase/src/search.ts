import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { EXCLUDED_DIRS, isSensitiveRelativePath, normalizePosix } from '@codx/shared';
import { scanRepository } from './scanner.js';

const execFileAsync = promisify(execFile);

export interface SearchMatch {
  filePath: string;
  line: number;
  column: number;
  lineText: string;
  engine: 'ripgrep' | 'builtin';
}

export interface SearchOptions {
  regex?: boolean;
  caseSensitive?: boolean;
  fileType?: string;
  maxResults?: number;
}

async function hasRipgrep(): Promise<boolean> {
  try {
    await execFileAsync('rg', ['--version'], { timeout: 2000 });
    return true;
  } catch {
    return false;
  }
}

export async function searchCodebase(
  rootPath: string,
  query: string,
  options: SearchOptions = {},
): Promise<SearchMatch[]> {
  const maxResults = options.maxResults ?? 100;
  if (!query.trim()) return [];

  if (await hasRipgrep()) {
    try {
      const args = ['--json', '--line-number', '--column'];
      if (!options.regex) args.push('--fixed-strings');
      if (!options.caseSensitive) args.push('--ignore-case');
      if (options.fileType) args.push('--type', options.fileType);
      for (const dir of EXCLUDED_DIRS) {
        args.push('--glob', `!${dir}/**`);
      }
      args.push('--glob', '!.env*', '--glob', '!*.pem', '--glob', '!*.key', '--', query, '.');

      const { stdout } = await execFileAsync('rg', args, {
        cwd: rootPath,
        timeout: 10_000,
        maxBuffer: 4 * 1024 * 1024,
      });

      const matches: SearchMatch[] = [];
      for (const line of stdout.split(/\r?\n/)) {
        if (!line.trim()) continue;
        const parsed = JSON.parse(line) as {
          type?: string;
          data?: {
            path?: { text?: string };
            line_number?: number;
            lines?: { text?: string };
            submatches?: Array<{ start?: number }>;
          };
        };
        if (parsed.type === 'match' && parsed.data?.path?.text) {
          const relPath = normalizePosix(parsed.data.path.text);
          if (isSensitiveRelativePath(relPath)) continue;
          matches.push({
            filePath: relPath,
            line: parsed.data.line_number ?? 1,
            column: (parsed.data.submatches?.[0]?.start ?? 0) + 1,
            lineText: (parsed.data.lines?.text ?? '').trimEnd(),
            engine: 'ripgrep',
          });
          if (matches.length >= maxResults) break;
        }
      }
      return matches;
    } catch (err) {
      // Exit code 1 from ripgrep means no matches
      if ((err as { code?: number }).code === 1) {
        return [];
      }
      // Fall through to built-in scanner on unexpected ripgrep invocation error
    }
  }

  const scan = await scanRepository(rootPath);
  const rx = options.regex
    ? new RegExp(query, options.caseSensitive ? 'g' : 'gi')
    : null;
  const needle = options.caseSensitive ? query : query.toLowerCase();
  const matches: SearchMatch[] = [];

  for (const file of scan.files) {
    if (options.fileType && !file.relativePath.endsWith(`.${options.fileType}`) && file.language !== options.fileType) {
      continue;
    }
    const content = await fs.readFile(path.join(scan.rootPath, file.relativePath), 'utf8').catch(() => null);
    if (content === null) continue;
    const lines = content.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const text = lines[i] ?? '';
      let col = -1;
      if (rx) {
        rx.lastIndex = 0;
        const m = rx.exec(text);
        if (m) col = m.index;
      } else {
        const hay = options.caseSensitive ? text : text.toLowerCase();
        col = hay.indexOf(needle);
      }
      if (col !== -1) {
        matches.push({
          filePath: file.relativePath,
          line: i + 1,
          column: col + 1,
          lineText: text,
          engine: 'builtin',
        });
        if (matches.length >= maxResults) return matches;
      }
    }
  }

  return matches;
}

export async function searchFilenames(rootPath: string, pattern: string): Promise<string[]> {
  const scan = await scanRepository(rootPath);
  const lower = pattern.toLowerCase();
  return scan.files
    .map((f) => f.relativePath)
    .filter((p) => p.toLowerCase().includes(lower));
}
