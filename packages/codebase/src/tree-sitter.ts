import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export interface TreeSitterStatus {
  initialized: boolean;
  runtime: 'web-tree-sitter';
  loadedLanguages: string[];
  error?: string;
}

export class TreeSitterManager {
  private ParserClass: any = null;
  private parsers = new Map<string, any>();
  private initialized = false;
  private initError?: string;

  async init(): Promise<TreeSitterStatus> {
    if (this.initialized) return this.getStatus();
    try {
      const mod = require('web-tree-sitter');
      const Parser = mod.default ?? mod;
      await Parser.init();
      this.ParserClass = Parser;
      this.initialized = true;
    } catch (err) {
      this.initError = (err as Error).message;
    }
    return this.getStatus();
  }

  async loadLanguage(language: string, wasmPath: string): Promise<boolean> {
    if (!this.initialized) {
      await this.init();
    }
    if (!this.ParserClass) return false;
    const Lang = await this.ParserClass.Language.load(wasmPath);
    const parser = new this.ParserClass();
    parser.setLanguage(Lang);
    this.parsers.set(language, parser);
    return true;
  }

  parseWithLanguage(language: string, source: string): { rootType: string; nodeCount: number } | null {
    const parser = this.parsers.get(language);
    if (!parser) return null;
    const tree = parser.parse(source);
    return {
      rootType: tree.rootNode.type,
      nodeCount: tree.rootNode.namedChildCount,
    };
  }

  getStatus(): TreeSitterStatus {
    return {
      initialized: this.initialized,
      runtime: 'web-tree-sitter',
      loadedLanguages: Array.from(this.parsers.keys()),
      error: this.initError,
    };
  }
}
