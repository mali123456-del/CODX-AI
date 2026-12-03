import path from 'node:path';
import { normalizePosix } from '@codx/shared';
import type { FileIndexEntry } from './indexer.js';

export interface DependencyEdge {
  from: string;
  to: string;
  relation: 'imports' | 'tests' | 'uses_service' | 'defines_route';
  confidence: 'proven' | 'inferred';
}

export interface DependencyGraph {
  nodes: string[];
  edges: DependencyEdge[];
}

function resolveRelativeImport(fromFile: string, specifier: string, knownFiles: Set<string>): string | null {
  if (!specifier.startsWith('.')) return null;
  const baseDir = path.posix.dirname(fromFile);
  const rawJoined = normalizePosix(path.posix.join(baseDir, specifier));
  const strippedJs = rawJoined.replace(/\.(js|mjs|cjs)$/, '');
  const candidates = [
    rawJoined,
    `${rawJoined}.ts`,
    `${rawJoined}.tsx`,
    `${rawJoined}.js`,
    `${strippedJs}.ts`,
    `${strippedJs}.tsx`,
    `${rawJoined}/index.ts`,
    `${rawJoined}/index.tsx`,
    `${rawJoined}/index.js`,
  ];
  for (const c of candidates) {
    if (knownFiles.has(c)) return c;
  }
  return null;
}

export function buildDependencyGraph(entries: FileIndexEntry[]): DependencyGraph {
  const knownFiles = new Set(entries.map((e) => e.filePath));
  const edges: DependencyEdge[] = [];

  for (const entry of entries) {
    for (const imp of entry.imports) {
      const resolved = resolveRelativeImport(entry.filePath, imp, knownFiles);
      if (resolved) {
        edges.push({
          from: entry.filePath,
          to: resolved,
          relation: 'imports',
          confidence: 'proven',
        });
      } else {
        edges.push({
          from: entry.filePath,
          to: imp,
          relation: 'imports',
          confidence: 'inferred',
        });
      }
    }

    if (/\.(test|spec)\./.test(entry.filePath)) {
      const stem = path.posix.basename(entry.filePath).replace(/\.(test|spec)\.[^.]+$/, '');
      for (const candidate of knownFiles) {
        if (candidate !== entry.filePath && path.posix.basename(candidate).startsWith(`${stem}.`)) {
          edges.push({
            from: entry.filePath,
            to: candidate,
            relation: 'tests',
            confidence: 'inferred',
          });
        }
      }
    }
  }

  return {
    nodes: Array.from(knownFiles),
    edges,
  };
}
