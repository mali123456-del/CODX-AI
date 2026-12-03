import { CodebaseIndex } from './indexer.js';
import { buildDependencyGraph } from './graph.js';
import { searchCodebase, searchFilenames } from './search.js';

export interface RetrievedContextItem {
  filePath: string;
  score: number;
  reasons: string[];
  symbols: string[];
}

export async function retrieveRelevantContext(params: {
  rootPath: string;
  index: CodebaseIndex;
  query: string;
  maxFiles?: number;
}): Promise<RetrievedContextItem[]> {
  const maxFiles = params.maxFiles ?? 8;
  const scores = new Map<string, { score: number; reasons: Set<string>; symbols: Set<string> }>();

  const bump = (filePath: string, delta: number, reason: string, symbol?: string) => {
    const cur = scores.get(filePath) ?? { score: 0, reasons: new Set<string>(), symbols: new Set<string>() };
    cur.score += delta;
    cur.reasons.add(reason);
    if (symbol) cur.symbols.add(symbol);
    scores.set(filePath, cur);
  };

  const terms = params.query
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length >= 2);

  for (const term of terms) {
    for (const sym of params.index.searchSymbols(term)) {
      bump(sym.filePath, 3, `symbol:${sym.symbolName}`, sym.symbolName);
    }
    for (const fileMatch of await searchFilenames(params.rootPath, term)) {
      bump(fileMatch, 2, `filename:${term}`);
    }
  }

  if (terms[0]) {
    const contentMatches = await searchCodebase(params.rootPath, terms[0], { maxResults: 30 });
    for (const m of contentMatches) {
      bump(m.filePath, 1.5, `content:${terms[0]}`);
    }
  }

  const graph = buildDependencyGraph(params.index.getAllEntries());
  const topSeedFiles = Array.from(scores.entries())
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, 3)
    .map(([fp]) => fp);

  for (const edge of graph.edges) {
    if (edge.confidence === 'proven' && topSeedFiles.includes(edge.from)) {
      bump(edge.to, 1, `imported_by:${edge.from}`);
    }
  }

  return Array.from(scores.entries())
    .map(([filePath, info]) => ({
      filePath,
      score: info.score,
      reasons: Array.from(info.reasons),
      symbols: Array.from(info.symbols),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, maxFiles);
}
