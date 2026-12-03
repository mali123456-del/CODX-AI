import fs from 'node:fs/promises';
import path from 'node:path';
import { CodxError } from '@codx/shared';
import { PgCodxStore } from './pg/pg-store.js';
import { SqliteCodxStore } from './sqlite-store.js';
import type { CodxStore } from './types.js';

export interface StoreConfig {
  dbMode?: 'postgres' | 'sqlite';
  databaseUrl?: string;
  sqlitePath?: string;
  nodeEnv?: string;
}

export async function createCodxStore(config: StoreConfig = {}): Promise<CodxStore> {
  const nodeEnv = config.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const dbMode = config.dbMode ?? (process.env.CODX_DB_MODE as 'postgres' | 'sqlite' | undefined);
  const databaseUrl = config.databaseUrl ?? process.env.DATABASE_URL;
  const sqlitePath = config.sqlitePath ?? process.env.CODX_SQLITE_PATH ?? './data/codx-local.sqlite';

  if (dbMode === 'postgres' || (databaseUrl && databaseUrl.trim().length > 0 && dbMode !== 'sqlite')) {
    if (!databaseUrl || !databaseUrl.trim()) {
      throw new CodxError('DB_CONFIG_ERROR', 'DATABASE_URL is required when PostgreSQL mode is selected', 500);
    }
    const store = new PgCodxStore(databaseUrl.trim());
    await store.migrate();
    return store;
  }

  // Enforce: never silently substitute SQLite in production unless explicitly requested via CODX_DB_MODE=sqlite
  if (nodeEnv === 'production' && dbMode !== 'sqlite') {
    throw new CodxError(
      'DB_CONFIG_ERROR',
      'Production deployment requires DATABASE_URL (PostgreSQL) or explicit CODX_DB_MODE=sqlite',
      500,
    );
  }

  if (sqlitePath !== ':memory:') {
    await fs.mkdir(path.dirname(path.resolve(sqlitePath)), { recursive: true });
  }
  const store = new SqliteCodxStore(sqlitePath);
  await store.migrate();
  return store;
}
