export type ProviderChoice = 'sarvam';
export type ResolvedProvider = 'sarvam';
export type EmbeddingMethod = 'gemini-embedding-2' | 'lexical-tfidf';

export interface DocumentChunk {
  id: string;
  docId: string;
  docTitle: string;
  index: number;
  text: string;
  charStart: number;
  charEnd: number;
  sectionHeading: string;
}

export interface StoredChunk extends DocumentChunk {
  embedding?: number[];
  embeddingModel?: EmbeddingMethod;
  lexicalTerms: Record<string, number>;
}

export interface RagDocument {
  id: string;
  title: string;
  filename: string;
  category: string;
  fileType: 'pdf' | 'txt' | 'md' | 'csv' | 'json' | 'note';
  sizeBytes: number;
  charCount: number;
  chunkCount: number;
  embeddingMethod: EmbeddingMethod;
  createdAt: string;
  isSeeded: boolean;
  preview: string;
  convertedFrom?: string;
  originalFilename?: string;
  hasConvertedPdf?: boolean;
}

export interface RetrievedSource {
  chunkId: string;
  docId: string;
  docTitle: string;
  chunkIndex: number;
  sectionHeading: string;
  text: string;
  score: number;
  denseScore: number;
  lexicalScore: number;
  matchType: 'hybrid' | 'semantic' | 'lexical';
}

export interface QueryRecord {
  id: string;
  question: string;
  answer: string;
  grounded: boolean;
  status: 'answered' | 'insufficient_context' | 'error';
  providerRequested: ProviderChoice;
  providerUsed: ResolvedProvider | null;
  modelUsed: string | null;
  embeddingMethod: EmbeddingMethod;
  docIds: string[];
  docTitles: string[];
  sources: RetrievedSource[];
  topScore: number;
  thresholdUsed: number;
  latencyMs: number;
  timestamp: string;
  errorCode?: string;
}

export interface ProviderStatus {
  sarvam: {
    configured: boolean;
    model: string;
    endpointHost: string;
  };
  gemini: {
    configured: boolean;
    embeddingModel: string;
  };
  persistence: {
    backend: string;
    storePathLabel: string;
    documentCount: number;
    chunkCount: number;
    embeddedChunkCount: number;
    queryHistoryCount: number;
    lastSavedAt: string;
  };
  limits: {
    maxFileSizeMb: number;
    allowedExtensions: string[];
    chunkSizeChars: number;
    chunkOverlapChars: number;
    defaultTopK: number;
    relevanceThreshold: number;
  };
}
