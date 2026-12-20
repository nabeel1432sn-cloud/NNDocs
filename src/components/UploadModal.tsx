import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, FileUp, Loader2, X } from 'lucide-react';
import { ApiError, createTextDocument, formatBytes, uploadDocumentFile } from '../api/client.ts';
import type { RagDocument } from '../types/rag.ts';

interface UploadModalProps {
  open: boolean;
  onClose: () => void;
  onUploaded: (doc: RagDocument) => void;
  initialMode?: 'file' | 'text';
}

export function UploadModal({
  open,
  onClose,
  onUploaded,
  initialMode = 'file',
}: UploadModalProps) {
  const [mode, setMode] = useState<'file' | 'text'>(initialMode);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Uploaded Document');
  const [content, setContent] = useState('');
  const [autoConvertToPdf, setAutoConvertToPdf] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
      setError(null);
      setSelectedFile(null);
      setTitle('');
      setContent('');
      setAutoConvertToPdf(true);
      setCategory(initialMode === 'text' ? 'Quick Note' : 'Uploaded Document');
    }
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, submitting]);

  if (!open) return null;

  const handleFilePicked = (file: File | null) => {
    setError(null);
    setSelectedFile(file);
    if (file && !title.trim()) {
      const cleaned = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      setTitle(cleaned.slice(0, 90));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'file') {
      if (!selectedFile) {
        setError('Choose a file to upload first.');
        return;
      }
      setSubmitting(true);
      try {
        const doc = await uploadDocumentFile(selectedFile, {
          title: title.trim() || undefined,
          category: category.trim() || 'Uploaded Document',
          autoConvertToPdf,
        });
        if (!doc || !doc.id) {
          throw new ApiError(
            'The server did not return the uploaded document. Please try again.',
            502
          );
        }
        onUploaded(doc);
        onClose();
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : 'Upload failed. Please check the file format and try again.'
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (title.trim().length < 2) {
      setError('Enter a document title (at least 2 characters).');
      return;
    }
    if (content.trim().length < 30) {
      setError('Paste at least 30 characters of text to index.');
      return;
    }

    setSubmitting(true);
    try {
      const doc = await createTextDocument({
        title: title.trim(),
        category: category.trim() || 'Quick Note',
        content: content.trim(),
      });
      if (!doc || !doc.id) {
        throw new ApiError(
          'The server did not return the saved note. Please try again.',
          502
        );
      }
      onUploaded(doc);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the text document.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upload-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="w-full max-w-lg bg-white rounded-xl border border-[#E2E8F0] shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0]">
          <h2 id="upload-modal-title" className="text-[17px] font-semibold text-[#0F172A]">
            Add Document to Knowledge Base
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-2 -mr-2 rounded-lg text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors cursor-pointer disabled:opacity-50"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Interactive segmented mode toggle */}
          <div className="flex items-center gap-1 p-1 bg-[#F1F5F9] rounded-lg">
            <button
              type="button"
              onClick={() => {
                setMode('file');
                setError(null);
              }}
              className={`flex-1 py-2 px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'file'
                  ? 'bg-white text-[#0F172A] shadow-sm'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Upload File
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('text');
                setError(null);
              }}
              className={`flex-1 py-2 px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                mode === 'text'
                  ? 'bg-white text-[#0F172A] shadow-sm'
                  : 'text-[#475569] hover:text-[#0F172A]'
              }`}
            >
              Paste Text
            </button>
          </div>

          {mode === 'file' ? (
            <div>
              <label
                htmlFor="upload-file-input"
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  const file = e.dataTransfer.files?.[0] ?? null;
                  if (file) handleFilePicked(file);
                }}
                className={`block border border-dashed rounded-lg px-5 py-7 text-center cursor-pointer transition-colors ${
                  dragActive
                    ? 'border-[#1D4ED8] bg-[#EFF6FF]'
                    : 'border-[#CBD5E1] bg-[#F8FAFC] hover:border-[#94A3B8]'
                }`}
              >
                <input
                  id="upload-file-input"
                  ref={fileInputRef}
                  type="file"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    if (file) handleFilePicked(file);
                    e.target.value = '';
                  }}
                />
                <FileUp className="w-6 h-6 text-[#475569] mx-auto mb-2.5" />
                {selectedFile ? (
                  <div>
                    <p className="text-sm font-medium text-[#0F172A] truncate max-w-full">
                      {selectedFile.name}
                    </p>
                    <p className="text-xs text-[#64748B] mt-1 tabular-nums">
                      {formatBytes(selectedFile.size)} · Click to choose another file
                    </p>
                  </div>
                ) : (
                  <div>
                    <p className="text-sm font-medium text-[#0F172A]">
                      Drop a file here or click to browse
                    </p>
                    <p className="text-xs text-[#64748B] mt-1">
                      Direct: PDF, TXT, MD, CSV, JSON · Auto-PDF: DOCX, PPTX, XLSX, HTML, RTF, XML, TSV &amp; more (max 10 MB)
                    </p>
                  </div>
                )}
              </label>

              <label className="mt-3 flex items-start gap-2.5 text-xs text-[#334155] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoConvertToPdf}
                  onChange={(e) => setAutoConvertToPdf(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-[#CBD5E1] text-[#1D4ED8] focus:ring-[#1D4ED8] cursor-pointer shrink-0"
                />
                <span>
                  <span className="font-medium text-[#0F172A]">Auto-convert unsupported documents to PDF</span>{' '}
                  <span className="text-[#64748B]">(default · converts DOCX, PPTX, XLSX, HTML, RTF, logs, and code into downloadable PDFs)</span>
                </span>
              </label>
            </div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="doc-title-input"
                className="block text-xs font-medium text-[#334155] mb-1.5"
              >
                Document Title
              </label>
              <input
                id="doc-title-input"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={mode === 'file' ? 'Derived from filename' : 'e.g. Onboarding Checklist'}
                maxLength={100}
                className="w-full h-10 px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
              />
            </div>

            <div>
              <label
                htmlFor="doc-category-input"
                className="block text-xs font-medium text-[#334155] mb-1.5"
              >
                Category
              </label>
              <select
                id="doc-category-input"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-10 px-3 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8]"
              >
                <option value="Uploaded Document">Uploaded Document</option>
                <option value="Product Manual">Product Manual</option>
                <option value="Company Policy">Company Policy</option>
                <option value="Support Guide">Support Guide</option>
                <option value="Project Brief">Project Brief</option>
                <option value="Quick Note">Quick Note</option>
              </select>
            </div>
          </div>

          {mode === 'text' ? (
            <div>
              <label
                htmlFor="doc-content-input"
                className="block text-xs font-medium text-[#334155] mb-1.5"
              >
                Content
              </label>
              <textarea
                id="doc-content-input"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                rows={6}
                placeholder="Paste product specs, policies, FAQs, or reference notes..."
                className="w-full p-3 text-sm bg-white border border-[#CBD5E1] rounded-lg text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]/20 focus:border-[#1D4ED8] resize-y"
              />
              <p className="text-xs text-[#64748B] mt-1 tabular-nums">
                {content.trim().length.toLocaleString()} characters · Automatically split and indexed on save
              </p>
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 px-3.5 py-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B] text-sm"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#E2E8F0]">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-[#334155] hover:text-[#0F172A] hover:bg-[#F1F5F9] rounded-lg transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Indexing...</span>
                </>
              ) : (
                <span>{mode === 'file' ? 'Upload & Index' : 'Save & Index'}</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
