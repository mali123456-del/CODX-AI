import type { CodxStore, KnowledgeDocumentRecord, MessageCitation } from '@codx/db';
import { sha256Hex } from '@codx/shared';

export interface EmbeddingAdapter {
  embed(texts: string[]): Promise<number[][]>;
}

export function chunkText(text: string, chunkSize = 800, overlap = 120): string[] {
  const clean = text.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    const end = Math.min(clean.length, start + chunkSize);
    chunks.push(clean.slice(start, end));
    if (end >= clean.length) break;
    start = Math.max(start + 1, end - overlap);
  }
  return chunks;
}

export async function ingestKnowledgeDocument(params: {
  store: CodxStore;
  tenantId: string;
  projectId?: string | null;
  title: string;
  sourceType: 'upload' | 'crawl' | 'project';
  sourceUri: string;
  content: string;
  embeddingAdapter?: EmbeddingAdapter;
}): Promise<KnowledgeDocumentRecord> {
  const texts = chunkText(params.content);
  const embeddings = params.embeddingAdapter && texts.length > 0 ? await params.embeddingAdapter.embed(texts) : null;

  return await params.store.createKnowledgeDocument({
    tenantId: params.tenantId,
    projectId: params.projectId ?? null,
    title: params.title,
    sourceType: params.sourceType,
    sourceUri: params.sourceUri,
    sha256: sha256Hex(params.content),
    chunks: texts.map((c, idx) => ({
      chunkIndex: idx,
      content: c,
      embedding: embeddings?.[idx] ?? null,
      metadata: { charLength: c.length },
    })),
  });
}

export async function retrieveKnowledgeWithCitations(params: {
  store: CodxStore;
  tenantId: string;
  query: string;
  projectId?: string;
  embeddingAdapter?: EmbeddingAdapter;
  limit?: number;
}): Promise<{
  results: Array<{
    documentId: string;
    documentTitle: string;
    sourceUri: string;
    chunkIndex: number;
    content: string;
    score: number;
  }>;
  citations: MessageCitation[];
}> {
  const queryEmbedding = params.embeddingAdapter ? (await params.embeddingAdapter.embed([params.query]))[0] : undefined;
  const hits = await params.store.searchKnowledgeChunks(params.tenantId, params.query, {
    projectId: params.projectId,
    queryEmbedding,
    limit: params.limit ?? 6,
  });

  const citations: MessageCitation[] = hits.map((h) => ({
    documentId: h.documentId,
    title: h.documentTitle,
    sourceUri: h.sourceUri,
    chunkIndex: h.chunkIndex,
    excerpt: h.content.slice(0, 220),
  }));

  return {
    results: hits.map((h) => ({
      documentId: h.documentId,
      documentTitle: h.documentTitle,
      sourceUri: h.sourceUri,
      chunkIndex: h.chunkIndex,
      content: h.content,
      score: h.score,
    })),
    citations,
  };
}
