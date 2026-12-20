import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Menu, Upload, X } from 'lucide-react';
import {
  ApiError,
  clearHistory,
  deleteDocument,
  fetchDocuments,
  fetchHistory,
  fetchStatus,
  reseedStarterDocuments,
} from './api/client.ts';
import { ArchitectureView } from './components/ArchitectureView.tsx';
import { AssistantView } from './components/AssistantView.tsx';
import { DocumentChunksDrawer } from './components/DocumentChunksDrawer.tsx';
import { DocumentsView } from './components/DocumentsView.tsx';
import { HistoryView } from './components/HistoryView.tsx';
import { UploadModal } from './components/UploadModal.tsx';
import type {
  ProviderStatus,
  QueryRecord,
  RagDocument,
} from './types/rag.ts';

type ActiveTab = 'assistant' | 'documents' | 'history' | 'architecture';

interface Notice {
  type: 'success' | 'error';
  message: string;
}

const NAV_ITEMS: Array<{ id: ActiveTab; label: string }> = [
  { id: 'assistant', label: 'Assistant' },
  { id: 'documents', label: 'Documents' },
  { id: 'history', label: 'Retrieval Log' },
  { id: 'architecture', label: 'Architecture' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('assistant');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [documents, setDocuments] = useState<RagDocument[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [history, setHistory] = useState<QueryRecord[]>([]);
  const [sessionRecords, setSessionRecords] = useState<QueryRecord[]>([]);
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadMode, setUploadMode] = useState<'file' | 'text'>('file');
  const [inspectDocId, setInspectDocId] = useState<string | null>(null);
  const [draftQuestion, setDraftQuestion] = useState<string | undefined>(undefined);
  const [notice, setNotice] = useState<Notice | null>(null);

  const showNotice = useCallback((type: Notice['type'], message: string) => {
    setNotice({ type, message });
    window.setTimeout(() => {
      setNotice((curr) => (curr?.message === message ? null : curr));
    }, 4500);
  }, []);

  const refreshAll = useCallback(async (selectAllIfNew = false) => {
    try {
      const [docs, hist, status] = await Promise.all([
        fetchDocuments(),
        fetchHistory(),
        fetchStatus(),
      ]);
      setDocuments(docs);
      setHistory(hist);
      setProviderStatus(status);
      setLoadError(null);
      if (selectAllIfNew) {
        setSelectedDocIds(docs.map((d) => d.id));
      } else {
        setSelectedDocIds((prev) => {
          const valid = new Set(docs.map((d) => d.id));
          const kept = prev.filter((id) => valid.has(id));
          return kept.length > 0 ? kept : docs.map((d) => d.id);
        });
      }
    } catch (err) {
      setLoadError(
        err instanceof ApiError
          ? err.message
          : 'Could not connect to the document server. Please refresh the page.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAll(true);
  }, [refreshAll]);

  const handleOpenUpload = (mode: 'file' | 'text' = 'file') => {
    setUploadMode(mode);
    setUploadOpen(true);
  };

  const handleDocumentUploaded = async (doc: RagDocument) => {
    if (!doc || typeof doc.id !== 'string' || !doc.id) {
      showNotice('error', 'Upload finished without document details. Refreshing library...');
      await refreshAll(false);
      return;
    }
    setDocuments((prev) => [
      doc,
      ...prev.filter((d): d is RagDocument => Boolean(d && d.id && d.id !== doc.id)),
    ]);
    setSelectedDocIds((prev) => (prev.includes(doc.id) ? prev : [doc.id, ...prev]));
    showNotice(
      'success',
      doc.convertedFrom
        ? `Auto-converted "${doc.originalFilename || doc.title}" from ${doc.convertedFrom.toUpperCase()} to PDF and indexed ${doc.chunkCount} chunks.`
        : `Indexed "${doc.title || doc.filename}" (${doc.chunkCount} chunks).`
    );
    try {
      setProviderStatus(await fetchStatus());
    } catch {
      // Status refresh is non-blocking
    }
  };

  const handleDeleteDocument = async (docId: string) => {
    const target = documents.find((d) => d.id === docId);
    try {
      await deleteDocument(docId);
      setDocuments((prev) => prev.filter((d) => d.id !== docId));
      setSelectedDocIds((prev) => prev.filter((id) => id !== docId));
      if (inspectDocId === docId) setInspectDocId(null);
      showNotice('success', `Removed "${target?.title || 'document'}" from the vector store.`);
      setProviderStatus(await fetchStatus());
    } catch (err) {
      showNotice(
        'error',
        err instanceof ApiError ? err.message : 'Unable to delete document.'
      );
    }
  };

  const handleReseed = async () => {
    try {
      const res = await reseedStarterDocuments();
      setDocuments(res.documents);
      setSelectedDocIds((prev) => {
        const merged = new Set([...prev, ...res.documents.map((d) => d.id)]);
        return Array.from(merged);
      });
      setProviderStatus(await fetchStatus());
      showNotice(
        'success',
        res.added > 0
          ? `Restored ${res.added} starter document${res.added === 1 ? '' : 's'}.`
          : 'All starter documents are already indexed.'
      );
    } catch (err) {
      showNotice(
        'error',
        err instanceof ApiError ? err.message : 'Could not restore starter documents.'
      );
    }
  };

  const handleQueryCompleted = async (record: QueryRecord) => {
    if (!record || typeof record.id !== 'string' || !record.id) return;
    setSessionRecords((prev) => [
      record,
      ...prev.filter((r): r is QueryRecord => Boolean(r && r.id && r.id !== record.id)),
    ]);
    setHistory((prev) => [
      record,
      ...prev.filter((r): r is QueryRecord => Boolean(r && r.id && r.id !== record.id)),
    ]);
    try {
      setProviderStatus(await fetchStatus());
    } catch {
      // Non-blocking status sync
    }
  };

  const handleClearHistory = async () => {
    try {
      await clearHistory();
      setHistory([]);
      setSessionRecords([]);
      setProviderStatus(await fetchStatus());
      showNotice('success', 'Retrieval log cleared.');
    } catch (err) {
      showNotice(
        'error',
        err instanceof ApiError ? err.message : 'Failed to clear retrieval log.'
      );
    }
  };

  const handleRunTestScenario = ({ question }: { question: string }) => {
    if (selectedDocIds.length === 0 && documents.length > 0) {
      setSelectedDocIds(documents.map((d) => d.id));
    }
    setDraftQuestion(question);
    setActiveTab('assistant');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleDocSelection = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-[#E2E8F0]">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('assistant');
              setMobileMenuOpen(false);
            }}
            className="font-display text-[19px] font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8] rounded"
          >
            NNDocs
          </button>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav
            className="hidden md:flex items-center gap-7 text-sm font-medium"
            aria-label="Primary navigation"
          >
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                    active
                      ? 'text-[#0F172A] border-[#1D4ED8]'
                      : 'text-[#475569] border-transparent hover:text-[#0F172A] hover:border-[#CBD5E1]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleOpenUpload('file')}
              className="hidden sm:inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Document</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="md:hidden p-2 rounded-lg text-[#334155] hover:bg-[#F1F5F9] cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile navigation drawer */}
        {mobileMenuOpen ? (
          <div className="md:hidden border-t border-[#E2E8F0] bg-white px-4 py-3 space-y-1">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium cursor-pointer ${
                    active
                      ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                      : 'text-[#334155] hover:bg-[#F8FAFC]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                handleOpenUpload('file');
              }}
              className="w-full mt-2 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>Upload Document</span>
            </button>
          </div>
        ) : null}
      </header>

      {/* Transient notification bar */}
      {notice ? (
        <div className="max-w-[1320px] w-full mx-auto px-4 sm:px-6 pt-4">
          <div
            role="status"
            className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg border text-sm ${
              notice.type === 'success'
                ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              {notice.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{notice.message}</span>
            </span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss notification"
              className="p-1 opacity-75 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ) : null}

      {/* Main Content */}
      <main className="flex-1 max-w-[1320px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {loadError ? (
          <div
            role="alert"
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B] text-sm mb-6"
          >
            <span className="inline-flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{loadError}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                setLoading(true);
                refreshAll(true);
              }}
              className="px-3.5 py-1.5 text-xs font-medium bg-white border border-[#FECACA] rounded-lg hover:bg-[#FEE2E2] cursor-pointer whitespace-nowrap self-start sm:self-center"
            >
              Retry
            </button>
          </div>
        ) : null}

        {activeTab === 'assistant' ? (
          <AssistantView
            documents={documents}
            selectedDocIds={selectedDocIds}
            onToggleDoc={toggleDocSelection}
            onSelectAll={() => setSelectedDocIds(documents.map((d) => d.id))}
            onClearSelection={() => setSelectedDocIds([])}
            onOpenUpload={handleOpenUpload}
            onInspectDoc={setInspectDocId}
            providerStatus={providerStatus}
            onQueryCompleted={handleQueryCompleted}
            sessionRecords={sessionRecords}
            initialDraftQuestion={draftQuestion}
            onDraftConsumed={() => setDraftQuestion(undefined)}
          />
        ) : null}

        {activeTab === 'documents' ? (
          <DocumentsView
            documents={documents}
            loading={loading}
            onOpenUpload={handleOpenUpload}
            onInspectDoc={setInspectDocId}
            onDeleteDoc={handleDeleteDocument}
            onReseed={handleReseed}
          />
        ) : null}

        {activeTab === 'history' ? (
          <HistoryView
            history={history}
            onClear={handleClearHistory}
            onInspectDoc={setInspectDocId}
          />
        ) : null}

        {activeTab === 'architecture' ? (
          <ArchitectureView
            status={providerStatus}
            onRunTestScenario={handleRunTestScenario}
            onOpenUpload={() => handleOpenUpload('file')}
            onGoToDocuments={() => setActiveTab('documents')}
          />
        ) : null}
      </main>

      <footer className="border-t border-[#E2E8F0] bg-white mt-auto">
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#64748B]">
          <span>NNDocs · Grounded Retrieval-Augmented Generation Workbench</span>
          <span>API credentials remain strictly server-side</span>
        </div>
      </footer>

      <UploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={handleDocumentUploaded}
        initialMode={uploadMode}
      />

      <DocumentChunksDrawer
        docId={inspectDocId}
        onClose={() => setInspectDocId(null)}
      />
    </div>
  );
}
