import React, { useMemo, useState } from 'react';
import { Download, Eye, FilePlus2, Loader2, RotateCcw, Search, Trash2 } from 'lucide-react';
import { formatBytes, formatRelativeTime, getConvertedPdfDownloadUrl } from '../api/client.ts';
import type { RagDocument } from '../types/rag.ts';

interface DocumentsViewProps {
  documents: RagDocument[];
  loading: boolean;
  onOpenUpload: (mode?: 'file' | 'text') => void;
  onInspectDoc: (docId: string) => void;
  onDeleteDoc: (docId: string) => Promise<void>;
  onReseed: () => Promise<void>;
}

export function DocumentsView({
  documents,
  loading,
  onOpenUpload,
  onInspectDoc,
  onDeleteDoc,
  onReseed,
}: DocumentsViewProps) {
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [reseeding, setReseeding] = useState(false);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const doc of documents) set.add(doc.category);
    return Array.from(set);
  }, [documents]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return documents.filter((doc) => {
      if (categoryFilter !== 'All' && doc.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        doc.title.toLowerCase().includes(q) ||
        doc.filename.toLowerCase().includes(q) ||
        doc.category.toLowerCase().includes(q) ||
        doc.preview.toLowerCase().includes(q)
      );
    });
  }, [documents, query, categoryFilter]);

  const totals = useMemo(() => {
    const chunks = documents.reduce((sum, d) => sum + d.chunkCount, 0);
    const bytes = documents.reduce((sum, d) => sum + d.sizeBytes, 0);
    const embedded = documents.filter((d) => d.embeddingMethod === 'gemini-embedding-2').length;
    return { chunks, bytes, embedded };
  }, [documents]);

  const handleDelete = async (docId: string) => {
    setDeletingId(docId);
    try {
      await onDeleteDoc(docId);
    } finally {
      setDeletingId(null);
    }
  };

  const handleReseed = async () => {
    setReseeding(true);
    try {
      await onReseed();
    } finally {
      setReseeding(false);
    }
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Document Library</h1>
          <p className="text-sm text-[#475569] mt-1 tabular-nums">
            {documents.length} documents · {totals.chunks} indexed chunks · {formatBytes(totals.bytes)} total · {totals.embedded} dense vector indexed
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleReseed}
            disabled={reseeding}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#334155] bg-white border border-[#E2E8F0] hover:bg-[#F8FAFC] rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            {reseeding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
            <span>Restore Samples</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenUpload('text')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>Paste Note</span>
          </button>
        </div>
      </div>

      {/* Filters toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg overflow-x-auto max-w-full">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                categoryFilter === cat
                  ? 'bg-white text-[#0F172A] shadow-sm'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by title or filename..."
            className="w-full h-9 pl-9 pr-3 text-sm bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#1D4ED8]"
          />
        </div>
      </div>

      {/* Table / Empty State */}
      <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-11 bg-[#F8FAFC] rounded animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <p className="text-sm font-medium text-[#0F172A]">
              {documents.length === 0
                ? 'Your knowledge base is empty'
                : 'No documents match your search'}
            </p>
            <p className="text-xs text-[#64748B] mt-1">
              {documents.length === 0
                ? 'Upload a PDF, TXT, Markdown, CSV, or JSON document to begin.'
                : 'Try adjusting your search text or selecting All categories.'}
            </p>
            {documents.length === 0 ? (
              <button
                type="button"
                onClick={() => onOpenUpload('file')}
                className="mt-4 px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
              >
                Upload First Document
              </button>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#475569]">
                  <th className="px-5 py-3">Document</th>
                  <th className="px-4 py-3 hidden sm:table-cell">Category</th>
                  <th className="px-4 py-3 hidden md:table-cell">Index Type</th>
                  <th className="px-4 py-3 text-right">Chunks</th>
                  <th className="px-4 py-3 text-right hidden sm:table-cell">Size</th>
                  <th className="px-4 py-3 text-right hidden lg:table-cell">Added</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] text-sm">
                {filtered.map((doc) => (
                  <tr key={doc.id} className="hover:bg-[#F8FAFC]/80 transition-colors">
                    <td className="px-5 py-3.5 max-w-[320px]">
                      <p className="font-medium text-[#0F172A] truncate">{doc.title}</p>
                      <p className="text-xs text-[#64748B] truncate mt-0.5">
                        {doc.filename} · {doc.fileType.toUpperCase()}
                        {doc.convertedFrom
                          ? ` · Converted from ${doc.convertedFrom.toUpperCase()}`
                          : ''}
                        {doc.isSeeded ? ' · Starter sample' : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#475569] whitespace-nowrap hidden sm:table-cell">
                      {doc.category}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#475569] whitespace-nowrap hidden md:table-cell">
                      {doc.embeddingMethod === 'gemini-embedding-2'
                        ? 'Gemini Vector'
                        : 'Lexical TF-IDF'}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs text-[#0F172A] tabular-nums">
                      {doc.chunkCount}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs text-[#475569] tabular-nums hidden sm:table-cell">
                      {formatBytes(doc.sizeBytes)}
                    </td>
                    <td className="px-4 py-3.5 text-right text-xs text-[#64748B] whitespace-nowrap hidden lg:table-cell">
                      {formatRelativeTime(doc.createdAt)}
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {doc.hasConvertedPdf ? (
                          <a
                            href={getConvertedPdfDownloadUrl(doc.id)}
                            className="p-2 rounded-lg text-[#475569] hover:text-[#1D4ED8] hover:bg-[#EFF6FF] transition-colors cursor-pointer"
                            title="Download converted PDF"
                            aria-label={`Download converted PDF for ${doc.title}`}
                          >
                            <Download className="w-4 h-4" />
                          </a>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => onInspectDoc(doc.id)}
                          className="p-2 rounded-lg text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors cursor-pointer"
                          title="Inspect chunks"
                          aria-label={`Inspect chunks for ${doc.title}`}
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === doc.id}
                          onClick={() => handleDelete(doc.id)}
                          className="p-2 rounded-lg text-[#64748B] hover:text-[#B91C1C] hover:bg-[#FEF2F2] transition-colors cursor-pointer disabled:opacity-50"
                          title="Remove document"
                          aria-label={`Delete ${doc.title}`}
                        >
                          {deletingId === doc.id ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Trash2 className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
