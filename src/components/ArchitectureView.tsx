import React from 'react';
import { ArrowRight, CheckCircle2, Info } from 'lucide-react';
import type { ProviderStatus } from '../types/rag.ts';

interface ArchitectureViewProps {
  status: ProviderStatus | null;
  onRunTestScenario: (opts: { question: string }) => void;
  onOpenUpload: () => void;
  onGoToDocuments: () => void;
}

const PIPELINE_STEPS = [
  { num: '01', title: 'Extract', desc: 'PDF, TXT, MD, CSV, JSON parsed server-side' },
  { num: '02', title: 'Chunk', desc: 'Overlapping section-aware passages' },
  { num: '03', title: 'Embed', desc: 'Gemini vectors + TF-IDF terms' },
  { num: '04', title: 'Persist', desc: 'Atomic JSON vector store on disk' },
  { num: '05', title: 'Retrieve', desc: 'Scoped hybrid similarity ranking' },
  { num: '06', title: 'Generate', desc: 'Sarvam AI grounded call' },
  { num: '07', title: 'Cite', desc: 'Answer with verifiable excerpts' },
];

const ENV_VARS = [
  {
    name: 'SARVAM_API_KEY',
    scope: 'Server only',
    required: 'For Sarvam AI',
    purpose: 'Sent as the api-subscription-key header to the Sarvam chat completions API.',
  },
  {
    name: 'SARVAM_MODEL',
    scope: 'Server only',
    required: 'Optional',
    purpose: 'Sarvam model identifier (defaults to sarvam-105b).',
  },
  {
    name: 'SARVAM_API_URL',
    scope: 'Server only',
    required: 'Optional',
    purpose: 'HTTPS endpoint for Sarvam chat completions.',
  },
  {
    name: 'GEMINI_API_KEY',
    scope: 'Server only',
    required: 'For embeddings',
    purpose: 'Powers server-side gemini-embedding-2 vector embeddings (with TF-IDF fallback).',
  },
  {
    name: 'APP_URL',
    scope: 'Server only',
    required: 'Optional',
    purpose: 'Public deployment URL injected by the hosting platform.',
  },
];

export function ArchitectureView({
  status,
  onRunTestScenario,
  onOpenUpload,
  onGoToDocuments,
}: ArchitectureViewProps) {
  return (
    <section className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
          RAG Architecture & Verification
        </h1>
        <p className="text-sm text-[#475569] mt-1 max-w-3xl leading-relaxed">
          How documents are extracted, chunked, embedded, persisted, retrieved, and sent to Sarvam AI strictly from the server without exposing credentials to the browser.
        </p>
      </div>

      {/* 7-Step RAG Pipeline Flow */}
      <div className="bg-white border border-[#E2E8F0] rounded-xl p-6">
        <h2 className="text-sm font-semibold text-[#0F172A] mb-5">Seven-Step RAG Pipeline</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-3">
          {PIPELINE_STEPS.map((step, idx) => (
            <div
              key={step.num}
              className="relative flex flex-col justify-between p-3.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC]"
            >
              <div>
                <p className="font-mono text-[11px] font-medium text-[#1D4ED8] tabular-nums">
                  {step.num}
                </p>
                <p className="text-sm font-semibold text-[#0F172A] mt-1">{step.title}</p>
                <p className="text-xs text-[#475569] mt-1 leading-relaxed">{step.desc}</p>
              </div>
              {idx < PIPELINE_STEPS.length - 1 ? (
                <ArrowRight className="hidden lg:block w-3.5 h-3.5 text-[#94A3B8] absolute -right-2.5 top-1/2 -translate-y-1/2 bg-white rounded-full" />
              ) : null}
            </div>
          ))}
        </div>
      </div>

      {/* Live Server Configuration Summary (booleans only, zero secrets) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5">
          <p className="text-xs font-medium text-[#64748B]">Sarvam AI Provider</p>
          <p className="text-lg font-semibold text-[#0F172A] mt-1.5">
            {status?.sarvam.configured ? 'Configured' : 'Not configured'}
          </p>
          <p className="text-xs text-[#475569] mt-1.5 leading-relaxed">
            {status?.sarvam.configured
              ? `Ready on server using model ${status.sarvam.model} via ${status.sarvam.endpointHost}.`
              : `Add SARVAM_API_KEY in your server .env or hosting environment settings. Target model: ${status?.sarvam.model || 'sarvam-105b'}.`}
          </p>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5">
          <p className="text-xs font-medium text-[#64748B]">Embedding Model</p>
          <p className="text-lg font-semibold text-[#0F172A] mt-1.5">
            {status?.gemini.configured ? 'Configured' : 'TF-IDF fallback'}
          </p>
          <p className="text-xs text-[#475569] mt-1.5 leading-relaxed">
            {status?.gemini.configured
              ? `Using ${status.gemini.embeddingModel} for semantic document and query vectors.`
              : 'Add GEMINI_API_KEY in server environment variables to enable neural vector embeddings.'}
          </p>
        </div>

        <div className="bg-white border border-[#E2E8F0] rounded-xl p-5">
          <p className="text-xs font-medium text-[#64748B]">Persistent Vector Store</p>
          <p className="text-lg font-semibold text-[#0F172A] mt-1.5 tabular-nums">
            {status?.persistence.chunkCount ?? 0} chunks
          </p>
          <p className="text-xs text-[#475569] mt-1.5 leading-relaxed tabular-nums">
            {status?.persistence.documentCount ?? 0} documents · {status?.persistence.embeddedChunkCount ?? 0} vector-embedded · Saved to{' '}
            <code className="font-mono text-[11px]">data/vector-store.json</code>
          </p>
        </div>
      </div>

      {/* Assignment Test Scenarios */}
      <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E8F0]">
          <h2 className="text-sm font-semibold text-[#0F172A]">Required Assignment Test Cases</h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Click any scenario below to verify the behavior live in the workspace.
          </p>
        </div>
        <div className="divide-y divide-[#E2E8F0]">
          {[
            {
              title: 'Question answered by a document',
              expected: 'Retrieves relevant chunks and returns a grounded answer with source citations.',
              actionLabel: 'Run test',
              onClick: () =>
                onRunTestScenario({
                  question: 'What is the warranty period and RMA requirement for the Nimbus Router X2?',
                }),
            },
            {
              title: 'Question not covered by documents',
              expected: 'Clearly refuses to invent an answer and reports insufficient information.',
              actionLabel: 'Run test',
              onClick: () =>
                onRunTestScenario({
                  question: 'What are the flight departure times from Bengaluru to Singapore tomorrow?',
                }),
            },
            {
              title: 'Invalid or unsupported file upload',
              expected: 'Displays a clear validation error without crashing the application.',
              actionLabel: 'Open uploader',
              onClick: onOpenUpload,
            },
            {
              title: 'Missing or invalid provider configuration',
              expected: 'Handles missing credentials gracefully without revealing secret values.',
              actionLabel: 'Test Sarvam path',
              onClick: () =>
                onRunTestScenario({
                  question: 'List the 7 steps of the required RAG workflow.',
                }),
            },
            {
              title: 'Persistence after refresh or server restart',
              expected: 'Starter and uploaded documents remain indexed in data/vector-store.json.',
              actionLabel: 'Inspect library',
              onClick: onGoToDocuments,
            },
          ].map((row) => (
            <div
              key={row.title}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-4"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#0F172A] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                  <span>{row.title}</span>
                </p>
                <p className="text-xs text-[#64748B] mt-1 sm:pl-6">{row.expected}</p>
              </div>
              <button
                type="button"
                onClick={row.onClick}
                className="self-start sm:self-center px-3.5 py-2 text-xs font-medium text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {row.actionLabel}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Environment Variable Names Reference */}
      <div className="bg-white border border-[#E2E8F0] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">Environment Variable Reference</h2>
            <p className="text-xs text-[#64748B] mt-0.5">
              Variable names only — never commit real keys or expose them in browser code.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-[#475569]">
            <Info className="w-3.5 h-3.5" />
            <span>See .env.example & README.md</span>
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#475569]">
                <th className="px-6 py-3">Variable Name</th>
                <th className="px-4 py-3">Scope</th>
                <th className="px-4 py-3">Requirement</th>
                <th className="px-6 py-3">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0] text-sm">
              {ENV_VARS.map((v) => (
                <tr key={v.name}>
                  <td className="px-6 py-3 font-mono text-xs text-[#0F172A] whitespace-nowrap">
                    {v.name}
                  </td>
                  <td className="px-4 py-3 text-xs text-[#475569] whitespace-nowrap">{v.scope}</td>
                  <td className="px-4 py-3 text-xs text-[#475569] whitespace-nowrap">{v.required}</td>
                  <td className="px-6 py-3 text-xs text-[#334155]">{v.purpose}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
