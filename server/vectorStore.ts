import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  EmbeddingMethod,
  QueryRecord,
  RagDocument,
  RetrievedSource,
  StoredChunk,
} from '../src/types/rag.ts';

interface PersistedVectorStore {
  version: number;
  lastSavedAt: string;
  documents: RagDocument[];
  chunks: StoredChunk[];
  queryHistory: QueryRecord[];
}

const STORE_DIR = process.env.VERCEL
  ? path.resolve('/tmp', 'nndocs-data')
  : path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(STORE_DIR, 'vector-store.json');
const MAX_HISTORY_ITEMS = 60;

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'can', 'could', 'did', 'do', 'does',
  'for', 'from', 'get', 'had', 'has', 'have', 'how', 'i', 'if', 'in', 'into', 'is', 'it',
  'its', 'may', 'me', 'my', 'no', 'not', 'of', 'on', 'or', 'our', 'please', 'shall',
  'should', 'so', 'some', 'tell', 'than', 'that', 'the', 'their', 'them', 'then', 'there',
  'these', 'they', 'this', 'those', 'to', 'too', 'us', 'use', 'was', 'we', 'were', 'what',
  'when', 'where', 'which', 'who', 'why', 'will', 'with', 'would', 'you', 'your',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^-+|-+$/g, ''))
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

export function computeLexicalTerms(text: string): Record<string, number> {
  const tokens = tokenize(text);
  const counts: Record<string, number> = {};
  for (const token of tokens) {
    counts[token] = (counts[token] ?? 0) + 1;
    // Basic stem variant for plural/verb matching
    if (token.length > 4 && token.endsWith('s') && !token.endsWith('ss')) {
      const stem = token.slice(0, -1);
      counts[stem] = (counts[stem] ?? 0) + 0.5;
    }
  }
  return counts;
}

export function cosineSimilarity(a?: number[], b?: number[]): number {
  if (!a || !b || a.length === 0 || b.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function computeLexicalOverlap(
  queryTokens: string[],
  chunkTerms: Record<string, number>,
  chunkHeading: string,
  chunkDocTitle: string,
  idfMap: Map<string, number>
): number {
  if (queryTokens.length === 0) return 0;
  const uniqueQuery = Array.from(new Set(queryTokens));
  const headingLower = `${chunkDocTitle} ${chunkHeading}`.toLowerCase();

  let matchedWeight = 0;
  let totalWeight = 0;

  for (const token of uniqueQuery) {
    const idf = idfMap.get(token) ?? 1.0;
    totalWeight += idf;

    const tf = chunkTerms[token] ?? (token.length > 4 && token.endsWith('s') ? chunkTerms[token.slice(0, -1)] ?? 0 : 0);
    if (tf > 0) {
      // Saturating TF boost
      const tfScore = Math.min(1, 0.65 + 0.18 * Math.log(1 + tf));
      matchedWeight += idf * tfScore;
    } else if (headingLower.includes(token)) {
      matchedWeight += idf * 0.55;
    }
  }

  return totalWeight > 0 ? Math.min(1, matchedWeight / totalWeight) : 0;
}

class VectorStore {
  private data: PersistedVectorStore = {
    version: 1,
    lastSavedAt: new Date().toISOString(),
    documents: [],
    chunks: [],
    queryHistory: [],
  };
  private loaded = false;
  private writeQueue: Promise<void> = Promise.resolve();

  async init(): Promise<void> {
    if (this.loaded) return;
    await fs.mkdir(STORE_DIR, { recursive: true });
    try {
      const raw = await fs.readFile(STORE_PATH, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedVectorStore>;
      this.data = {
        version: 1,
        lastSavedAt: parsed.lastSavedAt || new Date().toISOString(),
        documents: Array.isArray(parsed.documents) ? parsed.documents : [],
        chunks: Array.isArray(parsed.chunks) ? parsed.chunks : [],
        queryHistory: Array.isArray(parsed.queryHistory) ? parsed.queryHistory : [],
      };
    } catch {
      this.data = {
        version: 1,
        lastSavedAt: new Date().toISOString(),
        documents: [],
        chunks: [],
        queryHistory: [],
      };
    }
    this.loaded = true;
  }

  private async persist(): Promise<void> {
    this.data.lastSavedAt = new Date().toISOString();
    const payload = JSON.stringify(this.data);
    this.writeQueue = this.writeQueue.then(async () => {
      await fs.mkdir(STORE_DIR, { recursive: true });
      const tmpPath = path.resolve(STORE_DIR, `vector-store.${Date.now()}.tmp`);
      await fs.writeFile(tmpPath, payload, 'utf8');
      await fs.rename(tmpPath, STORE_PATH);
    });
    return this.writeQueue;
  }

  getDocuments(): RagDocument[] {
    return [...this.data.documents].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getDocument(docId: string): RagDocument | undefined {
    return this.data.documents.find((d) => d.id === docId);
  }

  getDocumentChunks(docId: string): Array<Omit<StoredChunk, 'embedding' | 'lexicalTerms'>> {
    return this.data.chunks
      .filter((c) => c.docId === docId)
      .sort((a, b) => a.index - b.index)
      .map(({ embedding: _e, lexicalTerms: _l, ...rest }) => rest);
  }

  getHistory(): QueryRecord[] {
    return [...this.data.queryHistory].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }

  getStats() {
    const embeddedChunkCount = this.data.chunks.filter(
      (c) => Array.isArray(c.embedding) && c.embedding.length > 0
    ).length;
    return {
      backend: 'Persistent JSON Vector Store',
      storePathLabel: 'data/vector-store.json',
      documentCount: this.data.documents.length,
      chunkCount: this.data.chunks.length,
      embeddedChunkCount,
      queryHistoryCount: this.data.queryHistory.length,
      lastSavedAt: this.data.lastSavedAt,
    };
  }

  hasDocument(docId: string): boolean {
    return this.data.documents.some((d) => d.id === docId);
  }

  async addDocument(doc: RagDocument, chunks: StoredChunk[]): Promise<void> {
    this.data.documents = [doc, ...this.data.documents.filter((d) => d.id !== doc.id)];
    this.data.chunks = [
      ...this.data.chunks.filter((c) => c.docId !== doc.id),
      ...chunks,
    ];
    await this.persist();
  }

  async deleteDocument(docId: string): Promise<boolean> {
    const before = this.data.documents.length;
    this.data.documents = this.data.documents.filter((d) => d.id !== docId);
    this.data.chunks = this.data.chunks.filter((c) => c.docId !== docId);
    if (this.data.documents.length === before) return false;
    await this.persist();
    return true;
  }

  async addQueryRecord(record: QueryRecord): Promise<void> {
    this.data.queryHistory = [record, ...this.data.queryHistory].slice(0, MAX_HISTORY_ITEMS);
    await this.persist();
  }

  async clearHistory(): Promise<void> {
    this.data.queryHistory = [];
    await this.persist();
  }

  searchChunks(options: {
    query: string;
    queryEmbedding?: number[];
    docIds?: string[];
    topK: number;
    embeddingMethodUsed: EmbeddingMethod;
  }): RetrievedSource[] {
    const scopedDocSet =
      options.docIds && options.docIds.length > 0 ? new Set(options.docIds) : null;
    const candidates = this.data.chunks.filter((c) =>
      scopedDocSet ? scopedDocSet.has(c.docId) : true
    );
    if (candidates.length === 0) return [];

    const queryTokens = tokenize(options.query);
    const idfMap = new Map<string, number>();
    const totalDocs = candidates.length;
    for (const token of new Set(queryTokens)) {
      let df = 0;
      for (const c of candidates) {
        if ((c.lexicalTerms[token] ?? 0) > 0) df += 1;
      }
      idfMap.set(token, Math.log((totalDocs + 1) / (df + 1)) + 1);
    }

    const scored: RetrievedSource[] = candidates.map((chunk) => {
      const hasDense =
        options.queryEmbedding &&
        options.queryEmbedding.length > 0 &&
        chunk.embedding &&
        chunk.embedding.length === options.queryEmbedding.length;

      const rawDense = hasDense
        ? Math.max(0, cosineSimilarity(options.queryEmbedding, chunk.embedding))
        : 0;
      const lexicalScore = computeLexicalOverlap(
        queryTokens,
        chunk.lexicalTerms,
        chunk.sectionHeading,
        chunk.docTitle,
        idfMap
      );

      let score = 0;
      let matchType: RetrievedSource['matchType'] = 'lexical';

      if (hasDense) {
        // Hybrid blend favors neural semantics while boosting exact term/ID matches
        score = rawDense * 0.72 + lexicalScore * 0.28;
        matchType = lexicalScore >= 0.25 ? 'hybrid' : 'semantic';
      } else {
        score = lexicalScore;
        matchType = 'lexical';
      }

      return {
        chunkId: chunk.id,
        docId: chunk.docId,
        docTitle: chunk.docTitle,
        chunkIndex: chunk.index,
        sectionHeading: chunk.sectionHeading,
        text: chunk.text,
        score: Number(score.toFixed(4)),
        denseScore: Number(rawDense.toFixed(4)),
        lexicalScore: Number(lexicalScore.toFixed(4)),
        matchType,
      };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, options.topK);
  }
}

export const vectorStore = new VectorStore();
