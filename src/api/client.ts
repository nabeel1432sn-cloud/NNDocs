import type {
  DocumentChunk,
  ProviderStatus,
  QueryRecord,
  RagDocument,
} from '../types/rag.ts';

export class ApiError extends Error {
  code?: string;
  status: number;
  record?: QueryRecord;

  constructor(message: string, status: number, code?: string, record?: QueryRecord) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.record = record;
  }
}

async function parseResponse<T>(res: Response): Promise<T> {
  const rawText = await res.text().catch(() => '');
  const contentType = res.headers.get('content-type') || '';
  let payload: Record<string, unknown> | null = null;

  if (rawText.trim().length > 0 && contentType.includes('application/json')) {
    try {
      payload = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      payload = null;
    }
  } else if (rawText.trim().startsWith('{') || rawText.trim().startsWith('[')) {
    try {
      payload = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      payload = null;
    }
  }

  if (!res.ok) {
    const message =
      payload && typeof payload.error === 'string'
        ? payload.error
        : `Request failed (HTTP ${res.status}). Please try again.`;
    throw new ApiError(
      message,
      res.status,
      payload && typeof payload.code === 'string' ? payload.code : undefined,
      payload?.record as QueryRecord | undefined
    );
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new ApiError(
      'The server returned an unexpected response format. Please wait a moment and try again.',
      res.status || 502,
      'INVALID_RESPONSE'
    );
  }

  return payload as T;
}

function assertDocument(value: unknown, status = 502): RagDocument {
  if (
    !value ||
    typeof value !== 'object' ||
    typeof (value as RagDocument).id !== 'string' ||
    !(value as RagDocument).id
  ) {
    throw new ApiError(
      'The server did not return the indexed document details. Please refresh the library and try again.',
      status,
      'MISSING_DOCUMENT'
    );
  }
  return value as RagDocument;
}

function assertQueryRecord(value: unknown, status = 502): QueryRecord {
  if (
    !value ||
    typeof value !== 'object' ||
    typeof (value as QueryRecord).id !== 'string' ||
    !(value as QueryRecord).id
  ) {
    throw new ApiError(
      'The server did not return a valid answer record. Please try again.',
      status,
      'MISSING_RECORD'
    );
  }
  return value as QueryRecord;
}

export async function fetchStatus(): Promise<ProviderStatus> {
  const res = await fetch('/api/status');
  return parseResponse<ProviderStatus>(res);
}

export async function fetchDocuments(): Promise<RagDocument[]> {
  const res = await fetch('/api/documents');
  const data = await parseResponse<{ documents?: unknown }>(res);
  return Array.isArray(data.documents)
    ? data.documents.filter((d): d is RagDocument => Boolean(d && typeof d === 'object' && typeof (d as RagDocument).id === 'string'))
    : [];
}

export async function fetchDocumentChunks(
  docId: string
): Promise<{ document: RagDocument; chunks: DocumentChunk[] }> {
  const res = await fetch(`/api/documents/${encodeURIComponent(docId)}/chunks`);
  const data = await parseResponse<{ document?: unknown; chunks?: unknown }>(res);
  return {
    document: assertDocument(data.document, res.status),
    chunks: Array.isArray(data.chunks) ? (data.chunks as DocumentChunk[]) : [],
  };
}

export async function uploadDocumentFile(
  file: File,
  meta?: { title?: string; category?: string; autoConvertToPdf?: boolean }
): Promise<RagDocument> {
  const formData = new FormData();
  formData.append('file', file);
  if (meta?.title) formData.append('title', meta.title);
  if (meta?.category) formData.append('category', meta.category);
  formData.append(
    'autoConvertToPdf',
    meta?.autoConvertToPdf === false ? 'false' : 'true'
  );
  const res = await fetch('/api/documents/upload', {
    method: 'POST',
    body: formData,
  });
  const data = await parseResponse<{ document?: unknown }>(res);
  return assertDocument(data.document, res.status);
}

export function getConvertedPdfDownloadUrl(docId: string): string {
  return `/api/documents/${encodeURIComponent(docId)}/download`;
}

export async function createTextDocument(input: {
  title: string;
  category: string;
  content: string;
}): Promise<RagDocument> {
  const res = await fetch('/api/documents/text', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await parseResponse<{ document?: unknown }>(res);
  return assertDocument(data.document, res.status);
}

export async function reseedStarterDocuments(): Promise<{
  added: number;
  documents: RagDocument[];
}> {
  const res = await fetch('/api/documents/reseed', { method: 'POST' });
  const data = await parseResponse<{ added?: unknown; documents?: unknown }>(res);
  return {
    added: typeof data.added === 'number' ? data.added : 0,
    documents: Array.isArray(data.documents)
      ? data.documents.filter((d): d is RagDocument => Boolean(d && typeof d === 'object' && typeof (d as RagDocument).id === 'string'))
      : [],
  };
}

export async function deleteDocument(docId: string): Promise<void> {
  const res = await fetch(`/api/documents/${encodeURIComponent(docId)}`, {
    method: 'DELETE',
  });
  await parseResponse<{ ok: boolean }>(res);
}

export async function askQuestion(input: {
  question: string;
  docIds: string[];
  topK?: number;
}): Promise<QueryRecord> {
  const res = await fetch('/api/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await parseResponse<{ record?: unknown }>(res);
  return assertQueryRecord(data.record, res.status);
}

export async function fetchHistory(): Promise<QueryRecord[]> {
  const res = await fetch('/api/history');
  const data = await parseResponse<{ history?: unknown }>(res);
  return Array.isArray(data.history)
    ? data.history.filter((r): r is QueryRecord => Boolean(r && typeof r === 'object' && typeof (r as QueryRecord).id === 'string'))
    : [];
}

export async function clearHistory(): Promise<void> {
  const res = await fetch('/api/history', { method: 'DELETE' });
  await parseResponse<{ ok: boolean }>(res);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatRelativeTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
