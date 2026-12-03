import fs from 'node:fs/promises';
import path from 'node:path';
import { createTwoFilesPatch } from 'diff';
import type { CodxStore, FileChangeRecord } from '@codx/db';
import {
  ConflictError,
  assertSafeExistingPath,
  assertSafeWritePath,
  normalizePosix,
  sha256Hex,
} from '@codx/shared';

export function computeUnifiedDiff(relativePath: string, before: string, after: string): string {
  const clean = normalizePosix(relativePath);
  return createTwoFilesPatch(`a/${clean}`, `b/${clean}`, before, after, 'before', 'after', { context: 3 });
}

export interface FileEditParams {
  store: CodxStore;
  tenantId: string;
  projectId: string;
  projectRoot: string;
  taskId?: string | null;
  checkpointId?: string | null;
  relativePath: string;
  operation: 'create' | 'edit' | 'delete';
  newContent?: string;
  expectedBeforeHash?: string;
}

export async function applySafeFileChange(params: FileEditParams): Promise<FileChangeRecord> {
  const relPosix = normalizePosix(params.relativePath);
  let beforeContent: string | null = null;
  let beforeHash: string | null = null;

  if (params.operation === 'create') {
    const targetPath = await assertSafeWritePath(params.projectRoot, relPosix);
    try {
      await fs.access(targetPath);
      throw new ConflictError(`File already exists: ${relPosix}`);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
    }
    const content = params.newContent ?? '';
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, content, 'utf8');
    const afterHash = sha256Hex(content);
    const unifiedDiff = computeUnifiedDiff(relPosix, '', content);
    return await params.store.recordFileChange({
      tenantId: params.tenantId,
      checkpointId: params.checkpointId ?? null,
      taskId: params.taskId ?? null,
      projectId: params.projectId,
      relativePath: relPosix,
      operation: 'create',
      beforeContent: null,
      afterContent: content,
      beforeHash: null,
      afterHash,
      unifiedDiff,
    });
  }

  const targetPath = await assertSafeExistingPath(params.projectRoot, relPosix);
  beforeContent = await fs.readFile(targetPath, 'utf8');
  beforeHash = sha256Hex(beforeContent);

  if (params.expectedBeforeHash && params.expectedBeforeHash !== beforeHash) {
    throw new ConflictError(
      `File ${relPosix} changed on disk since inspection (expected ${params.expectedBeforeHash.slice(0, 8)}, found ${beforeHash.slice(0, 8)})`,
    );
  }

  if (params.operation === 'delete') {
    await fs.unlink(targetPath);
    const unifiedDiff = computeUnifiedDiff(relPosix, beforeContent, '');
    return await params.store.recordFileChange({
      tenantId: params.tenantId,
      checkpointId: params.checkpointId ?? null,
      taskId: params.taskId ?? null,
      projectId: params.projectId,
      relativePath: relPosix,
      operation: 'delete',
      beforeContent,
      afterContent: null,
      beforeHash,
      afterHash: null,
      unifiedDiff,
    });
  }

  const afterContent = params.newContent ?? beforeContent;
  await fs.writeFile(targetPath, afterContent, 'utf8');
  const afterHash = sha256Hex(afterContent);
  const unifiedDiff = computeUnifiedDiff(relPosix, beforeContent, afterContent);

  return await params.store.recordFileChange({
    tenantId: params.tenantId,
    checkpointId: params.checkpointId ?? null,
    taskId: params.taskId ?? null,
    projectId: params.projectId,
    relativePath: relPosix,
    operation: 'edit',
    beforeContent,
    afterContent,
    beforeHash,
    afterHash,
    unifiedDiff,
  });
}

export async function restoreCheckpointSafe(params: {
  store: CodxStore;
  tenantId: string;
  projectRoot: string;
  checkpointId: string;
  force?: boolean;
}): Promise<{ restoredFiles: string[]; skippedConflicts: Array<{ path: string; reason: string }> }> {
  const changes = await params.store.listFileChangesForCheckpoint(params.tenantId, params.checkpointId);
  const reversed = [...changes].reverse();
  const restoredFiles: string[] = [];
  const skippedConflicts: Array<{ path: string; reason: string }> = [];

  for (const ch of reversed) {
    const safeTarget = await assertSafeWritePath(params.projectRoot, ch.relativePath);
    if (ch.operation === 'create') {
      try {
        const current = await fs.readFile(safeTarget, 'utf8');
        if (!params.force && ch.afterHash && sha256Hex(current) !== ch.afterHash) {
          skippedConflicts.push({
            path: ch.relativePath,
            reason: 'File was modified outside checkpoint; refusing to delete user changes',
          });
          continue;
        }
        await fs.unlink(safeTarget);
        restoredFiles.push(ch.relativePath);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          restoredFiles.push(ch.relativePath);
        } else {
          throw err;
        }
      }
    } else if (ch.operation === 'edit') {
      try {
        const current = await fs.readFile(safeTarget, 'utf8');
        if (!params.force && ch.afterHash && sha256Hex(current) !== ch.afterHash) {
          skippedConflicts.push({
            path: ch.relativePath,
            reason: 'File was modified after checkpoint; refusing to overwrite unrelated changes',
          });
          continue;
        }
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
      }
      if (ch.beforeContent !== null) {
        await fs.mkdir(path.dirname(safeTarget), { recursive: true });
        await fs.writeFile(safeTarget, ch.beforeContent, 'utf8');
        restoredFiles.push(ch.relativePath);
      }
    } else if (ch.operation === 'delete') {
      if (ch.beforeContent !== null) {
        await fs.mkdir(path.dirname(safeTarget), { recursive: true });
        await fs.writeFile(safeTarget, ch.beforeContent, 'utf8');
        restoredFiles.push(ch.relativePath);
      }
    }
  }

  return { restoredFiles, skippedConflicts };
}
