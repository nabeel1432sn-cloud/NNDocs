import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Trash2,
} from 'lucide-react';
import { formatRelativeTime } from '../api/client.ts';
import type { QueryRecord } from '../types/rag.ts';
import { RichAnswerText } from './RichAnswerText.tsx';

interface HistoryViewProps {
  history: QueryRecord[];
  onClear: () => Promise<void>;
  onInspectDoc: (docId: string) => void;
}

type StatusFilter = 'all' | 'answered' | 'insufficient_context' | 'error';

export function HistoryView({ history, onClear, onInspectDoc }: HistoryViewProps) {
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);

  const filtered = useMemo(() => {
    if (filter === 'all') return history;
    return history.filter((item) => item.status === filter);
  }, [history, filter]);

  const handleClear = async () => {
    setClearing(true);
    try {
      await onClear();
    } finally {
      setClearing(false);
    }
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">Retrieval Log</h1>
          <p className="text-sm text-[#475569] mt-1 tabular-nums">
            {history.length} saved quer{history.length === 1 ? 'y' : 'ies'} persisted across server restarts
          </p>
        </div>
        {history.length > 0 ? (
          <button
            type="button"
            disabled={clearing}
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#475569] hover:text-[#B91C1C] bg-white border border-[#E2E8F0] hover:border-[#FECACA] rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear Log</span>
          </button>
        ) : null}
      </div>

      <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg w-fit overflow-x-auto max-w-full">
        {(
          [
            ['all', 'All'],
            ['answered', 'Answered'],
            ['insufficient_context', 'Insufficient'],
            ['error', 'Errors'],
          ] as Array<[StatusFilter, string]>
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => setFilter(val)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              filter === val
                ? 'bg-white text-[#0F172A] shadow-sm'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="bg-white border border-[#E2E8F0] rounded-xl divide-y divide-[#E2E8F0]">
        {filtered.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <p className="text-sm font-medium text-[#0F172A]">
              {history.length === 0
                ? 'No queries logged yet'
                : 'No entries match this filter'}
            </p>
            <p className="text-xs text-[#64748B] mt-1">
              Questions asked in the Assistant view are saved here with retrieval scores and source details.
            </p>
          </div>
        ) : (
          filtered.map((item) => {
            const expanded = expandedId === item.id;
            return (
              <div key={item.id} className="p-5">
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : item.id)}
                  className="w-full text-left flex items-start justify-between gap-4 cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-[15px] font-medium text-[#0F172A] leading-snug">
                      {item.question}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1.5 text-xs text-[#64748B] tabular-nums">
                      {item.status === 'answered' ? (
                        <span className="inline-flex items-center gap-1 font-medium text-[#15803D]">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Answered
                        </span>
                      ) : item.status === 'insufficient_context' ? (
                        <span className="inline-flex items-center gap-1 font-medium text-[#B45309]">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Insufficient context
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-medium text-[#B91C1C]">
                          <AlertCircle className="w-3.5 h-3.5" />
                          Error
                        </span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>Top match {(item.topScore * 100).toFixed(0)}%</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.latencyMs} ms</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatRelativeTime(item.timestamp)}</span>
                    </div>
                  </div>
                  <span className="text-[#64748B] shrink-0 mt-1">
                    {expanded ? (
                      <ChevronUp className="w-4 h-4" />
                    ) : (
                      <ChevronDown className="w-4 h-4" />
                    )}
                  </span>
                </button>

                {expanded ? (
                  <div className="mt-4 pt-4 border-t border-[#E2E8F0] space-y-4">
                    <RichAnswerText text={item.answer} maxCitation={item.sources.length} />
                    {item.sources.length > 0 ? (
                      <div className="space-y-2">
                        <p className="text-xs font-medium text-[#475569]">Retrieved sources</p>
                        <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                          {item.sources.map((src, idx) => (
                            <button
                              key={src.chunkId}
                              type="button"
                              onClick={() => onInspectDoc(src.docId)}
                              className="text-[#1D4ED8] hover:underline cursor-pointer tabular-nums"
                            >
                              [{idx + 1}] {src.docTitle} · Chunk {src.chunkIndex + 1} ({(src.score * 100).toFixed(0)}%)
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
