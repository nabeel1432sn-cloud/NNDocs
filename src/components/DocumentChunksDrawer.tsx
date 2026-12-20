import React, { useEffect, useState } from 'react';
import { AlertCircle, Download, Loader2, X } from 'lucide-react';
import {
  ApiError,
  fetchDocumentChunks,
  formatBytes,
  getConvertedPdfDownloadUrl,
} from '../api/client.ts';
import type { DocumentChunk, RagDocument } from '../types/rag.ts';

interface DocumentChunksDrawerProps {
  docId: string | null;
  onClose: () => void;
}

export function DocumentChunksDrawer({ docId, onClose }: DocumentChunksDrawerProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doc, setDoc] = useState<RagDocument | null>(null);
  const [chunks, setChunks] = useState<DocumentChunk[]>([]);

  useEffect(() => {
    if (!docId) return;
    let active = true;
    setLoading(true);
    setError(null);
    fetchDocumentChunks(docId)
      .then((res) => {
        if (!active) return;
        setDoc(res.document);
        setChunks(res.chunks);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : 'Unable to load chunks for this document.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [docId]);

  useEffect(() => {
    if (!docId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [docId, onClose]);

  if (!docId) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Document chunks inspector"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="w-full max-w-xl bg-white h-full border-l border-[#E2E8F0] flex flex-col shadow-xl">
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[#E2E8F0]">
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold text-[#0F172A] truncate">
              {doc?.title || 'Indexed Chunks'}
            </h2>
            {doc ? (
              <p className="text-xs text-[#64748B] mt-1 tabular-nums truncate">
                {doc.fileType.toUpperCase()}
                {doc.convertedFrom ? ` (from ${doc.convertedFrom.toUpperCase()})` : ''} ·{' '}
                {formatBytes(doc.sizeBytes)} · {doc.chunkCount} chunks ·{' '}
                {doc.embeddingMethod === 'gemini-embedding-2'
                  ? 'Gemini Embeddings'
                  : 'Lexical TF-IDF Index'}
              </p>
            ) : null}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {doc?.hasConvertedPdf ? (
              <a
                href={getConvertedPdfDownloadUrl(doc.id)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>PDF</span>
              </a>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="p-2 -mr-2 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
              aria-label="Close inspector"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {loading ? (
            <div className="flex items-center justify-center py-16 text-sm text-[#64748B] gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Loading indexed chunks...</span>
            </div>
          ) : error ? (
            <div className="flex items-start gap-2.5 px-4 py-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-sm text-[#991B1B]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          ) : chunks.length === 0 ? (
            <p className="text-sm text-[#64748B] py-12 text-center">
              No chunks were found for this document.
            </p>
          ) : (
            chunks.map((chunk) => (
              <div
                key={chunk.id}
                className="border-b border-[#E2E8F0] pb-4 last:border-b-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B] mb-2">
                  <span className="font-medium text-[#0F172A]">
                    Chunk {chunk.index + 1} · {chunk.sectionHeading}
                  </span>
                  <span className="font-mono tabular-nums">
                    {chunk.charStart.toLocaleString()}–{chunk.charEnd.toLocaleString()} chars
                  </span>
                </div>
                <p className="text-[13.5px] leading-relaxed text-[#334155] whitespace-pre-wrap">
                  {chunk.text}
                </p>
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
