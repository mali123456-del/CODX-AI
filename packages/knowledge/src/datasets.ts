import type { CodxStore, DatasetRecord } from '@codx/db';
import { detectSecretsInText, sha256Hex } from '@codx/shared';

export interface DatasetInspection {
  recordCount: number;
  duplicateCount: number;
  sensitiveFindings: Array<{ recordIndex: number; type: string; preview: string }>;
}

export function inspectDatasetRecords(records: Array<Record<string, unknown>>): DatasetInspection {
  const seen = new Set<string>();
  let duplicateCount = 0;
  const sensitiveFindings: Array<{ recordIndex: number; type: string; preview: string }> = [];

  records.forEach((rec, idx) => {
    const canonical = JSON.stringify(rec);
    const hash = sha256Hex(canonical);
    if (seen.has(hash)) {
      duplicateCount++;
    } else {
      seen.add(hash);
    }

    const secrets = detectSecretsInText(canonical);
    for (const s of secrets) {
      sensitiveFindings.push({ recordIndex: idx, type: s.type, preview: s.preview });
    }
  });

  return {
    recordCount: records.length,
    duplicateCount,
    sensitiveFindings,
  };
}

export async function createValidatedDataset(params: {
  store: CodxStore;
  tenantId: string;
  projectId?: string | null;
  name: string;
  records: Array<Record<string, unknown>>;
}): Promise<{ dataset: DatasetRecord; inspection: DatasetInspection }> {
  const existing = await params.store.listDatasets(params.tenantId);
  const previousMax = existing
    .filter((d) => d.name === params.name)
    .reduce((max, d) => Math.max(max, d.version), 0);

  const inspection = inspectDatasetRecords(params.records);
  const dataset = await params.store.createDataset({
    tenantId: params.tenantId,
    projectId: params.projectId ?? null,
    name: params.name,
    version: previousMax + 1,
    recordCount: inspection.recordCount,
    duplicateCount: inspection.duplicateCount,
    sensitiveFindingsCount: inspection.sensitiveFindings.length,
    records: params.records,
  });

  return { dataset, inspection };
}
