import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  FilePlus2,
  Loader2,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { ApiError, askQuestion, formatBytes } from '../api/client.ts';
import type {
  ProviderStatus,
  QueryRecord,
  RagDocument,
  RetrievedSource,
} from '../types/rag.ts';
import { RichAnswerText } from './RichAnswerText.tsx';

interface AssistantViewProps {
  documents: RagDocument[];
  selectedDocIds: string[];
  onToggleDoc: (docId: string) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onOpenUpload: (mode?: 'file' | 'text') => void;
  onInspectDoc: (docId: string) => void;
  providerStatus: ProviderStatus | null;
  onQueryCompleted: (record: QueryRecord) => void;
  sessionRecords: QueryRecord[];
  initialDraftQuestion?: string;
  onDraftConsumed?: () => void;
}

const STARTER_PROMPTS = [
  {
    label: 'Reset procedure',
    question: 'How do I perform a factory reset on the Nimbus Router X2, and what settings are cleared?',
  },
  {
    label: 'Assignment rubric',
    question: 'How are marks distributed in the intern project assignment evaluation rubric?',
  },
  {
    label: 'Leave & stipend',
    question: 'How many PTO days can carry over into next year, and what is the home office stipend?',
  },
  {
    label: 'Out-of-scope test',
    question: 'What is the cafeteria lunch menu for Friday?',
  },
];

function SourceCard({
  source,
  index,
  highlighted,
  onInspectDoc,
}: {
  source: RetrievedSource;
  index: number;
  highlighted: boolean;
  onInspectDoc: (docId: string) => void;
}) {
  return (
    <div
      id={`source-${source.chunkId}`}
      className={`rounded-lg border p-4 transition-colors duration-200 ${
        highlighted
          ? 'border-[#1D4ED8] bg-[#EFF6FF]/60'
          : 'border-[#E2E8F0] bg-[#F8FAFC]'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
          <span className="font-mono font-medium text-[#1D4ED8]">Source {index + 1}</span>
          <span className="text-[#CBD5E1]" aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => onInspectDoc(source.docId)}
            className="font-medium text-[#0F172A] hover:text-[#1D4ED8] hover:underline cursor-pointer"
          >
            {source.docTitle}
          </button>
          <span className="text-[#CBD5E1]" aria-hidden="true">·</span>
          <span className="text-[#64748B]">{source.sectionHeading}</span>
        </div>
        <span className="text-xs font-mono text-[#475569] tabular-nums">
          Chunk {source.chunkIndex + 1} · {(source.score * 100).toFixed(0)}% match
          {source.matchType === 'hybrid'
            ? ' (hybrid)'
            : source.matchType === 'semantic'
              ? ' (vector)'
              : ' (lexical)'}
        </span>
      </div>
      <p className="text-[13.5px] leading-relaxed text-[#334155] whitespace-pre-wrap">
        {source.text}
      </p>
    </div>
  );
}

export function AssistantView({
  documents,
  selectedDocIds,
  onToggleDoc,
  onSelectAll,
  onClearSelection,
  onOpenUpload,
  onInspectDoc,
  providerStatus,
  onQueryCompleted,
  sessionRecords,
  initialDraftQuestion,
  onDraftConsumed,
}: AssistantViewProps) {
  const [question, setQuestion] = useState('');
  const [docSearch, setDocSearch] = useState('');
  const [mobileScopeOpen, setMobileScopeOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [expandedSourcesById, setExpandedSourcesById] = useState<Record<string, boolean>>({});
  const [highlightedChunkId, setHighlightedChunkId] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  React.useEffect(() => {
    if (initialDraftQuestion) {
      setQuestion(initialDraftQuestion);
      onDraftConsumed?.();
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [initialDraftQuestion, onDraftConsumed]);

  const filteredDocs = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    if (!q) return documents;
    return documents.filter(
      (d) =>
        d.title.toLowerCase().includes(q) ||
        d.category.toLowerCase().includes(q) ||
        d.filename.toLowerCase().includes(q)
    );
  }, [documents, docSearch]);

  const selectedSet = useMemo(() => new Set(selectedDocIds), [selectedDocIds]);

  const activeProviderLabel = useMemo(() => {
    if (!providerStatus) return 'Checking server configuration...';
    return providerStatus.sarvam.configured
      ? `Sarvam AI · ${providerStatus.sarvam.model}`
      : 'Sarvam AI · SARVAM_API_KEY not set';
  }, [providerStatus]);

  const submitQuery = async (promptText?: string) => {
    const finalQuestion = (promptText ?? question).trim();
    if (!finalQuestion) {
      setInlineError('Type a question about your documents first.');
      return;
    }
    if (selectedDocIds.length === 0) {
      setInlineError('Select at least one document in Search Scope before asking.');
      return;
    }

    setInlineError(null);
    setSubmitting(true);
    try {
      const record = await askQuestion({
        question: finalQuestion,
        docIds: selectedDocIds,
      });
      onQueryCompleted(record);
      setExpandedSourcesById((prev) => ({
        ...prev,
        [record.id]: record.status === 'answered',
      }));
      if (!promptText) setQuestion('');
    } catch (err) {
      if (err instanceof ApiError && err.record) {
        onQueryCompleted(err.record);
        if (!promptText) setQuestion('');
      } else {
        setInlineError(
          err instanceof ApiError
            ? err.message
            : 'Unable to reach the server. Please verify the app is running and try again.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCitationJump = (record: QueryRecord, sourceNumber: number) => {
    const source = record.sources[sourceNumber - 1];
    if (!source) return;
    setExpandedSourcesById((prev) => ({ ...prev, [record.id]: true }));
    setHighlightedChunkId(source.chunkId);
    setTimeout(() => {
      const el = document.getElementById(`source-${source.chunkId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
    setTimeout(() => {
      setHighlightedChunkId((current) => (current === source.chunkId ? null : current));
    }, 2400);
  };

  const scopePanel = (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E2E8F0]">
        <div>
          <h2 className="text-sm font-semibold text-[#0F172A]">Search Scope</h2>
          <p className="text-xs text-[#64748B] tabular-nums mt-0.5">
            {selectedDocIds.length} of {documents.length} selected
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={onSelectAll}
            className="text-[#1D4ED8] hover:underline font-medium cursor-pointer whitespace-nowrap"
          >
            All
          </button>
          <span className="text-[#CBD5E1]" aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onClearSelection}
            className="text-[#475569] hover:text-[#0F172A] hover:underline cursor-pointer whitespace-nowrap"
          >
            Clear
          </button>
        </div>
      </div>

      <div className="relative my-3">
        <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={docSearch}
          onChange={(e) => setDocSearch(e.target.value)}
          placeholder="Filter documents..."
          aria-label="Filter documents"
          className="w-full h-9 pl-8 pr-3 text-xs bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:bg-white focus:border-[#1D4ED8]"
        />
      </div>

      <div className="flex-1 overflow-y-auto space-y-1 pr-0.5 min-h-[140px] max-h-[320px] lg:max-h-none">
        {filteredDocs.length === 0 ? (
          <p className="text-xs text-[#64748B] py-6 text-center">
            {documents.length === 0
              ? 'No documents uploaded yet.'
              : 'No documents match your filter.'}
          </p>
        ) : (
          filteredDocs.map((doc) => {
            const checked = selectedSet.has(doc.id);
            return (
              <div
                key={doc.id}
                className={`group flex items-start gap-2.5 px-2.5 py-2.5 rounded-lg transition-colors ${
                  checked ? 'bg-[#F1F5F9]/80' : 'hover:bg-[#F8FAFC]'
                }`}
              >
                <input
                  id={`scope-${doc.id}`}
                  type="checkbox"
                  checked={checked}
                  onChange={() => onToggleDoc(doc.id)}
                  className="mt-0.5 w-4 h-4 rounded border-[#CBD5E1] text-[#1D4ED8] focus:ring-[#1D4ED8] cursor-pointer shrink-0"
                />
                <label
                  htmlFor={`scope-${doc.id}`}
                  className="flex-1 min-w-0 cursor-pointer"
                >
                  <p className="text-[13px] font-medium text-[#0F172A] leading-snug truncate">
                    {doc.title}
                  </p>
                  <p className="text-[11.5px] text-[#64748B] mt-0.5 tabular-nums truncate">
                    {doc.fileType.toUpperCase()} · {doc.chunkCount} chunks · {formatBytes(doc.sizeBytes)}
                  </p>
                </label>
                <button
                  type="button"
                  onClick={() => onInspectDoc(doc.id)}
                  title="Inspect chunks"
                  aria-label={`Inspect chunks for ${doc.title}`}
                  className="p-1.5 rounded text-[#94A3B8] hover:text-[#0F172A] hover:bg-white cursor-pointer shrink-0"
                >
                  <Eye className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>

      <div className="pt-3 mt-3 border-t border-[#E2E8F0]">
        <button
          type="button"
          onClick={() => onOpenUpload('file')}
          className="w-full inline-flex items-center justify-center gap-2 h-9 px-3 text-xs font-medium text-[#0F172A] bg-white border border-[#E2E8F0] hover:bg-[#F8FAFC] rounded-lg transition-colors cursor-pointer"
        >
          <FilePlus2 className="w-3.5 h-3.5" />
          <span>Add File or Note</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[296px_minmax(0,1fr)] gap-6 items-start">
      {/* Mobile collapsible document selector */}
      <div className="lg:hidden bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
        <button
          type="button"
          onClick={() => setMobileScopeOpen((v) => !v)}
          className="w-full flex items-center justify-between px-4 py-3 text-sm font-medium text-[#0F172A] cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[#475569]" />
            <span>Search Scope ({selectedDocIds.length}/{documents.length})</span>
          </span>
          {mobileScopeOpen ? (
            <ChevronUp className="w-4 h-4 text-[#64748B]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#64748B]" />
          )}
        </button>
        {mobileScopeOpen ? (
          <div className="px-4 pb-4 border-t border-[#E2E8F0] pt-3">{scopePanel}</div>
        ) : null}
      </div>

      {/* Desktop sticky sidebar */}
      <aside className="hidden lg:block bg-white border border-[#E2E8F0] rounded-xl p-5 sticky top-20 max-h-[calc(100vh-104px)] overflow-hidden">
        {scopePanel}
      </aside>

      {/* Main Q&A Workbench */}
      <section className="space-y-5 min-w-0">
        {/* Provider bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[#E2E8F0]">
          <p className="text-xs font-medium text-[#0F172A]">Answer Model · Sarvam AI</p>
          <p className="text-xs text-[#64748B] truncate">{activeProviderLabel}</p>
        </div>

        {/* Question composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuery();
          }}
          className="bg-white border border-[#E2E8F0] rounded-xl p-4 sm:p-5"
        >
          <label
            htmlFor="rag-question-input"
            className="block text-sm font-medium text-[#0F172A] mb-2.5"
          >
            Ask a question grounded in your selected documents
          </label>
          <div className="relative">
            <textarea
              ref={inputRef}
              id="rag-question-input"
              rows={2}
              value={question}
              onChange={(e) => {
                setQuestion(e.target.value);
                if (inlineError) setInlineError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submitQuery();
                }
              }}
              placeholder="e.g. What is the factory reset procedure for the Nimbus Router X2?"
              className="w-full pr-14 pl-3.5 py-2.5 text-[15px] leading-relaxed bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:bg-white focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15 resize-none"
              maxLength={1000}
            />
            <button
              type="submit"
              disabled={submitting}
              aria-label="Ask question"
              className="absolute right-2.5 bottom-2.5 w-9 h-9 inline-flex items-center justify-center rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white transition-colors cursor-pointer disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ArrowUp className="w-4 h-4" />
              )}
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 text-xs text-[#64748B]">
            <span>Press Enter to ask · Shift+Enter for newline</span>
            <span className="tabular-nums">{question.length}/1000</span>
          </div>

          {inlineError ? (
            <div
              role="alert"
              className="mt-3 flex items-start gap-2 px-3 py-2.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B] text-sm"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{inlineError}</span>
            </div>
          ) : null}
        </form>

        {/* Loading skeleton while retrieving + generating */}
        {submitting ? (
          <div className="bg-white border border-[#E2E8F0] rounded-xl p-6 space-y-3">
            <div className="flex items-center gap-2 text-sm text-[#475569]">
              <Loader2 className="w-4 h-4 animate-spin text-[#1D4ED8]" />
              <span>Retrieving matching chunks and generating grounded answer...</span>
            </div>
            <div className="h-3.5 w-4/5 bg-[#F1F5F9] rounded animate-pulse" />
            <div className="h-3.5 w-3/5 bg-[#F1F5F9] rounded animate-pulse" />
          </div>
        ) : null}

        {/* Empty / Welcome state */}
        {sessionRecords.length === 0 && !submitting ? (
          <div className="pt-4 pb-6">
            <h1 className="text-[clamp(1.75rem,3vw,2.25rem)] font-bold tracking-tight text-[#0F172A] text-balance">
              Answers tied directly to your source documents
            </h1>
            <p className="mt-2.5 text-[15px] text-[#475569] max-w-2xl leading-relaxed">
              Every query retrieves relevant sections from your persistent vector store, verifies relevance, and asks the selected model to answer strictly from those excerpts with citations.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-6">
              {STARTER_PROMPTS.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => submitQuery(item.question)}
                  className="text-left p-4 bg-white border border-[#E2E8F0] hover:border-[#94A3B8] rounded-xl transition-colors cursor-pointer group"
                >
                  <p className="text-xs font-medium text-[#1D4ED8] mb-1">{item.label}</p>
                  <p className="text-sm text-[#1E293B] leading-snug group-hover:text-[#0F172A]">
                    {item.question}
                  </p>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* Grounded Answer Thread */}
        <div className="space-y-4">
          {sessionRecords.map((record) => {
            const isExpanded = Boolean(expandedSourcesById[record.id]);
            const isAnswered = record.status === 'answered';
            const isInsufficient = record.status === 'insufficient_context';

            return (
              <article
                key={record.id}
                className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden"
              >
                <div className="px-5 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC]/60">
                  <p className="text-[15px] font-semibold text-[#0F172A] leading-snug">
                    {record.question}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1.5 text-xs text-[#64748B] tabular-nums">
                    {isAnswered ? (
                      <span className="inline-flex items-center gap-1 font-medium text-[#15803D]">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Grounded answer
                      </span>
                    ) : isInsufficient ? (
                      <span className="inline-flex items-center gap-1 font-medium text-[#B45309]">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Insufficient evidence
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-medium text-[#B91C1C]">
                        <AlertCircle className="w-3.5 h-3.5" />
                        Configuration or API error
                      </span>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>
                      {record.providerUsed && record.modelUsed
                        ? `Sarvam AI (${record.modelUsed})`
                        : 'Sarvam AI'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {record.embeddingMethod === 'gemini-embedding-2'
                        ? 'Vector + Lexical'
                        : 'Lexical TF-IDF'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{record.latencyMs} ms</span>
                  </div>
                </div>

                <div className="p-5">
                  <RichAnswerText
                    text={record.answer}
                    maxCitation={record.sources.length}
                    onCitationClick={(num) => handleCitationJump(record, num)}
                  />

                  {/* Expandable source citations */}
                  <div className="mt-5 pt-4 border-t border-[#E2E8F0]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSourcesById((prev) => ({
                            ...prev,
                            [record.id]: !prev[record.id],
                          }))
                        }
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#334155] hover:text-[#0F172A] cursor-pointer"
                      >
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                        <span className="tabular-nums">
                          {isAnswered
                            ? `View ${record.sources.length} source excerpt${record.sources.length === 1 ? '' : 's'}`
                            : `View ${record.sources.length} top retrieved passage${record.sources.length === 1 ? '' : 's'} (top score ${(record.topScore * 100).toFixed(0)}%)`}
                        </span>
                      </button>

                      <span className="text-xs text-[#64748B] tabular-nums">
                        Searched {record.docTitles.length} document{record.docTitles.length === 1 ? '' : 's'}
                      </span>
                    </div>

                    {isExpanded ? (
                      <div className="mt-3 space-y-3">
                        {record.sources.length === 0 ? (
                          <p className="text-xs text-[#64748B]">
                            No passages were retrieved from the selected documents.
                          </p>
                        ) : (
                          record.sources.map((src, idx) => (
                            <SourceCard
                              key={src.chunkId}
                              source={src}
                              index={idx}
                              highlighted={highlightedChunkId === src.chunkId}
                              onInspectDoc={onInspectDoc}
                            />
                          ))
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
