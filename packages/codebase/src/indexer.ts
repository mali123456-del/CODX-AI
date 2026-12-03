import fs from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';
import { sha256Hex } from '@codx/shared';
import type { ScannedFile } from './scanner.js';

export type SymbolKind =
  | 'function'
  | 'method'
  | 'class'
  | 'interface'
  | 'type'
  | 'import'
  | 'export'
  | 'component'
  | 'route'
  | 'module';

export interface IndexedSymbol {
  filePath: string;
  symbolName: string;
  symbolType: SymbolKind;
  language: string;
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
  fileHash: string;
  indexVersion: number;
  lastIndexedAt: string;
  detail?: string;
}

export interface FileIndexEntry {
  filePath: string;
  language: string;
  fileHash: string;
  lastIndexedAt: string;
  symbols: IndexedSymbol[];
  imports: string[];
}

export const INDEX_VERSION = 1;

function extractTypeScriptSymbols(
  filePath: string,
  content: string,
  language: string,
  fileHash: string,
  lastIndexedAt: string,
): { symbols: IndexedSymbol[]; imports: string[] } {
  const scriptKind =
    language === 'tsx'
      ? ts.ScriptKind.TSX
      : language === 'jsx'
        ? ts.ScriptKind.JSX
        : language === 'javascript'
          ? ts.ScriptKind.JS
          : ts.ScriptKind.TS;

  const sourceFile = ts.createSourceFile(filePath, content, ts.ScriptTarget.Latest, true, scriptKind);
  const symbols: IndexedSymbol[] = [];
  const imports: string[] = [];

  const pushSymbol = (node: ts.Node, symbolName: string, symbolType: SymbolKind, detail?: string) => {
    const start = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    const end = sourceFile.getLineAndCharacterOfPosition(node.getEnd());
    symbols.push({
      filePath,
      symbolName,
      symbolType,
      language,
      startLine: start.line + 1,
      startColumn: start.character + 1,
      endLine: end.line + 1,
      endColumn: end.character + 1,
      fileHash,
      indexVersion: INDEX_VERSION,
      lastIndexedAt,
      detail,
    });
  };

  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const target = node.moduleSpecifier.text;
      imports.push(target);
      pushSymbol(node, target, 'import');
    } else if (ts.isExportDeclaration(node)) {
      const mod = node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) ? node.moduleSpecifier.text : '*';
      pushSymbol(node, mod, 'export');
    } else if (ts.isFunctionDeclaration(node) && node.name) {
      const name = node.name.text;
      const isComponent = /^[A-Z]/.test(name) && (language === 'tsx' || language === 'jsx');
      pushSymbol(node, name, isComponent ? 'component' : 'function');
    } else if (ts.isClassDeclaration(node) && node.name) {
      pushSymbol(node, node.name.text, 'class');
    } else if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) {
      pushSymbol(node, node.name.text, 'method');
    } else if (ts.isInterfaceDeclaration(node)) {
      pushSymbol(node, node.name.text, 'interface');
    } else if (ts.isTypeAliasDeclaration(node)) {
      pushSymbol(node, node.name.text, 'type');
    } else if (ts.isVariableStatement(node)) {
      const isExported = node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
      for (const decl of node.declarationList.declarations) {
        if (ts.isIdentifier(decl.name)) {
          const name = decl.name.text;
          const isFn =
            decl.initializer &&
            (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer));
          if (isFn) {
            const isComp = /^[A-Z]/.test(name) && (language === 'tsx' || language === 'jsx');
            pushSymbol(decl, name, isComp ? 'component' : 'function');
          } else if (isExported) {
            pushSymbol(decl, name, 'export');
          }
        }
      }
    } else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const methodName = node.expression.name.text;
      if (['get', 'post', 'put', 'patch', 'delete'].includes(methodName) && node.arguments.length >= 2) {
        const firstArg = node.arguments[0];
        if (firstArg && ts.isStringLiteral(firstArg) && firstArg.text.startsWith('/')) {
          pushSymbol(node, `${methodName.toUpperCase()} ${firstArg.text}`, 'route');
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return { symbols, imports };
}

function extractGenericSymbols(
  filePath: string,
  content: string,
  language: string,
  fileHash: string,
  lastIndexedAt: string,
): { symbols: IndexedSymbol[]; imports: string[] } {
  const symbols: IndexedSymbol[] = [];
  const imports: string[] = [];
  const lines = content.split(/\r?\n/);

  lines.forEach((line, idx) => {
    const lineNum = idx + 1;
    if (language === 'python') {
      const fn = line.match(/^\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
      if (fn?.[1]) {
        symbols.push({
          filePath,
          symbolName: fn[1],
          symbolType: 'function',
          language,
          startLine: lineNum,
          startColumn: 1,
          endLine: lineNum,
          endColumn: line.length + 1,
          fileHash,
          indexVersion: INDEX_VERSION,
          lastIndexedAt,
        });
      }
      const cls = line.match(/^\s*class\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (cls?.[1]) {
        symbols.push({
          filePath,
          symbolName: cls[1],
          symbolType: 'class',
          language,
          startLine: lineNum,
          startColumn: 1,
          endLine: lineNum,
          endColumn: line.length + 1,
          fileHash,
          indexVersion: INDEX_VERSION,
          lastIndexedAt,
        });
      }
      const imp = line.match(/^\s*(?:from\s+([A-Za-z0-9_.]+)\s+import|import\s+([A-Za-z0-9_.]+))/);
      const target = imp?.[1] ?? imp?.[2];
      if (target) {
        imports.push(target);
        symbols.push({
          filePath,
          symbolName: target,
          symbolType: 'import',
          language,
          startLine: lineNum,
          startColumn: 1,
          endLine: lineNum,
          endColumn: line.length + 1,
          fileHash,
          indexVersion: INDEX_VERSION,
          lastIndexedAt,
        });
      }
    } else if (language === 'rust') {
      const fn = line.match(/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (fn?.[1]) {
        symbols.push({
          filePath,
          symbolName: fn[1],
          symbolType: 'function',
          language,
          startLine: lineNum,
          startColumn: 1,
          endLine: lineNum,
          endColumn: line.length + 1,
          fileHash,
          indexVersion: INDEX_VERSION,
          lastIndexedAt,
        });
      }
      const st = line.match(/^\s*(?:pub\s+)?(?:struct|enum|trait)\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (st?.[1]) {
        symbols.push({
          filePath,
          symbolName: st[1],
          symbolType: 'type',
          language,
          startLine: lineNum,
          startColumn: 1,
          endLine: lineNum,
          endColumn: line.length + 1,
          fileHash,
          indexVersion: INDEX_VERSION,
          lastIndexedAt,
        });
      }
      const mod = line.match(/^\s*(?:pub\s+)?mod\s+([A-Za-z_][A-Za-z0-9_]*)/);
      if (mod?.[1]) {
        symbols.push({
          filePath,
          symbolName: mod[1],
          symbolType: 'module',
          language,
          startLine: lineNum,
          startColumn: 1,
          endLine: lineNum,
          endColumn: line.length + 1,
          fileHash,
          indexVersion: INDEX_VERSION,
          lastIndexedAt,
        });
      }
    }
  });

  return { symbols, imports };
}

export class CodebaseIndex {
  public readonly projectId: string;
  public readonly rootPath: string;
  private entries = new Map<string, FileIndexEntry>();
  private lastScanAt: string | null = null;

  constructor(projectId: string, rootPath: string) {
    this.projectId = projectId;
    this.rootPath = rootPath;
  }

  async indexFiles(files: ScannedFile[]): Promise<{ indexed: number; unchanged: number; removed: number }> {
    const activePaths = new Set(files.map((f) => f.relativePath));
    let removed = 0;
    for (const existingPath of this.entries.keys()) {
      if (!activePaths.has(existingPath)) {
        this.entries.delete(existingPath);
        removed++;
      }
    }

    let indexed = 0;
    let unchanged = 0;
    for (const file of files) {
      const existing = this.entries.get(file.relativePath);
      if (existing && existing.fileHash === file.sha256) {
        unchanged++;
        continue;
      }
      await this.indexSingleFile(file.relativePath, file.language, file.sha256);
      indexed++;
    }

    this.lastScanAt = new Date().toISOString();
    return { indexed, unchanged, removed };
  }

  async indexSingleFile(relativePath: string, language: string, knownHash?: string): Promise<FileIndexEntry> {
    const fullPath = path.join(this.rootPath, relativePath);
    const content = await fs.readFile(fullPath, 'utf8');
    const fileHash = knownHash ?? sha256Hex(content);
    const now = new Date().toISOString();

    const extracted = ['typescript', 'tsx', 'javascript', 'jsx'].includes(language)
      ? extractTypeScriptSymbols(relativePath, content, language, fileHash, now)
      : extractGenericSymbols(relativePath, content, language, fileHash, now);

    const entry: FileIndexEntry = {
      filePath: relativePath,
      language,
      fileHash,
      lastIndexedAt: now,
      symbols: extracted.symbols,
      imports: extracted.imports,
    };
    this.entries.set(relativePath, entry);
    return entry;
  }

  removeFile(relativePath: string): boolean {
    return this.entries.delete(relativePath);
  }

  searchSymbols(query: string, symbolType?: SymbolKind): IndexedSymbol[] {
    const q = query.trim().toLowerCase();
    const results: IndexedSymbol[] = [];
    for (const entry of this.entries.values()) {
      for (const sym of entry.symbols) {
        if (symbolType && sym.symbolType !== symbolType) continue;
        if (!q || sym.symbolName.toLowerCase().includes(q)) {
          results.push(sym);
        }
      }
    }
    return results;
  }

  getAllEntries(): FileIndexEntry[] {
    return Array.from(this.entries.values());
  }

  getHealth(): {
    projectId: string;
    indexVersion: number;
    fileCount: number;
    symbolCount: number;
    lastScanAt: string | null;
  } {
    let symbolCount = 0;
    for (const entry of this.entries.values()) {
      symbolCount += entry.symbols.length;
    }
    return {
      projectId: this.projectId,
      indexVersion: INDEX_VERSION,
      fileCount: this.entries.size,
      symbolCount,
      lastScanAt: this.lastScanAt,
    };
  }
}
