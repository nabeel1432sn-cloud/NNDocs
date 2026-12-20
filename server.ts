import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  ALLOWED_EXTENSIONS,
  CHUNK_OVERLAP_CHARS,
  CHUNK_SIZE_CHARS,
  MAX_FILE_SIZE_BYTES,
  FileValidationError,
  chunkDocument,
  deriveTitleFromFilename,
  extractTextFromUpload,
  normalizeText,
} from './server/extractor.ts';
import {
  deleteConvertedPdf,
  resolveSafeConvertedPath,
  saveConvertedPdf,
} from './server/pdfConverter.ts';
import {
  ProviderConfigError,
  generateEmbeddings,
  generateGroundedAnswer,
  getProviderConfiguration,
  scrubSecrets,
} from './server/aiProviders.ts';
import { SEED_DOCUMENTS } from './server/seedData.ts';
import { computeLexicalTerms, vectorStore } from './server/vectorStore.ts';
import type { QueryRecord, RagDocument, StoredChunk } from './src/types/rag.ts';

const PORT = Number(process.env.PORT) || 3000;
const DEFAULT_TOP_K = 4;
const LEXICAL_THRESHOLD = 0.16;
const HYBRID_THRESHOLD = 0.28;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE_BYTES, files: 1 },
});

async function indexDocumentContent(params: {
  id: string;
  title: string;
  filename: string;
  category: string;
  fileType: RagDocument['fileType'];
  content: string;
  sizeBytes: number;
  isSeeded: boolean;
  convertedFrom?: string;
  originalFilename?: string;
  hasConvertedPdf?: boolean;
}): Promise<RagDocument> {
  const normalized = normalizeText(params.content);
  const rawChunks = chunkDocument(params.id, params.title, normalized);
  const { embeddings, method } = await generateEmbeddings(rawChunks.map((c) => c.text));

  const storedChunks: StoredChunk[] = rawChunks.map((chunk, idx) => ({
    ...chunk,
    embedding: embeddings[idx],
    embeddingModel: embeddings[idx] ? method : 'lexical-tfidf',
    lexicalTerms: computeLexicalTerms(`${chunk.docTitle} ${chunk.sectionHeading} ${chunk.text}`),
  }));

  const doc: RagDocument = {
    id: params.id,
    title: params.title,
    filename: params.filename,
    category: params.category,
    fileType: params.fileType,
    sizeBytes: params.sizeBytes,
    charCount: normalized.length,
    chunkCount: storedChunks.length,
    embeddingMethod: method,
    createdAt: new Date().toISOString(),
    isSeeded: params.isSeeded,
    preview: normalized.replace(/\s+/g, ' ').slice(0, 180),
    ...(params.convertedFrom ? { convertedFrom: params.convertedFrom } : {}),
    ...(params.originalFilename && params.convertedFrom
      ? { originalFilename: params.originalFilename }
      : {}),
    ...(params.hasConvertedPdf ? { hasConvertedPdf: true } : {}),
  };

  await vectorStore.addDocument(doc, storedChunks);
  return doc;
}

async function seedMissingStarterDocuments(onlyIfEmpty: boolean): Promise<number> {
  if (onlyIfEmpty && vectorStore.getDocuments().length > 0) return 0;
  let added = 0;
  for (const seed of SEED_DOCUMENTS) {
    if (vectorStore.hasDocument(seed.id)) continue;
    await indexDocumentContent({
      id: seed.id,
      title: seed.title,
      filename: seed.filename,
      category: seed.category,
      fileType: seed.fileType,
      content: seed.content,
      sizeBytes: Buffer.byteLength(seed.content, 'utf8'),
      isSeeded: true,
    });
    added += 1;
  }
  return added;
}

const textDocSchema = z.object({
  title: z.string().trim().min(2, 'Title must be at least 2 characters.').max(100),
  category: z.string().trim().min(1).max(40).optional(),
  content: z.string().trim().min(30, 'Please enter at least 30 characters of text.').max(200_000),
});

const askSchema = z.object({
  question: z.string().trim().min(2, 'Please enter a question.').max(1000),
  docIds: z.array(z.string().min(1)).optional(),
  topK: z.number().int().min(1).max(8).optional(),
});

async function createApp() {
  await vectorStore.init();
  await seedMissingStarterDocuments(true);

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // Basic hardening headers compatible with AI Studio iframe embedding
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.get('/api/status', (_req, res) => {
    const providerConfig = getProviderConfiguration();
    res.json({
      ...providerConfig,
      persistence: vectorStore.getStats(),
      limits: {
        maxFileSizeMb: MAX_FILE_SIZE_BYTES / (1024 * 1024),
        allowedExtensions: [...ALLOWED_EXTENSIONS],
        chunkSizeChars: CHUNK_SIZE_CHARS,
        chunkOverlapChars: CHUNK_OVERLAP_CHARS,
        defaultTopK: DEFAULT_TOP_K,
        relevanceThreshold: HYBRID_THRESHOLD,
      },
    });
  });

  app.get('/api/documents', (_req, res) => {
    res.json({ documents: vectorStore.getDocuments() });
  });

  app.get('/api/documents/:id/chunks', (req, res) => {
    const docId = req.params.id;
    const doc = vectorStore.getDocument(docId);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.', code: 'NOT_FOUND' });
      return;
    }
    res.json({
      document: doc,
      chunks: vectorStore.getDocumentChunks(docId),
    });
  });

  app.post('/api/documents/upload', (req, res, next) => {
    upload.single('file')(req, res, async (err: unknown) => {
      if (err) {
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          res.status(413).json({
            error: 'Uploaded file exceeds the 10 MB size limit.',
            code: 'FILE_TOO_LARGE',
          });
          return;
        }
        res.status(400).json({
          error: 'Could not process the uploaded file. Please try again with a single supported document.',
          code: 'UPLOAD_ERROR',
        });
        return;
      }

      try {
        const file = req.file;
        if (!file) {
          res.status(400).json({
            error: 'No file was provided. Please select a PDF, TXT, MD, CSV, or JSON file.',
            code: 'MISSING_FILE',
          });
          return;
        }

        const customTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
        const customCategory =
          typeof req.body?.category === 'string' ? req.body.category.trim() : '';
        const rawAutoConvert = req.body?.autoConvertToPdf;
        const autoConvertToPdf =
          rawAutoConvert === undefined || rawAutoConvert === ''
            ? true
            : String(rawAutoConvert).toLowerCase() !== 'false';

        const extracted = await extractTextFromUpload(
          file.buffer,
          file.originalname,
          file.mimetype,
          { autoConvertToPdf, titleOverride: customTitle }
        );

        const docId = `doc-${crypto.randomUUID()}`;
        let hasConvertedPdf = false;
        if (extracted.convertedPdfBuffer) {
          const savedPath = await saveConvertedPdf(docId, extracted.convertedPdfBuffer);
          hasConvertedPdf = Boolean(savedPath);
        }

        const doc = await indexDocumentContent({
          id: docId,
          title:
            customTitle.slice(0, 100) ||
            deriveTitleFromFilename(extracted.originalFilename),
          filename: extracted.safeFilename,
          category: customCategory.slice(0, 40) || 'Uploaded Document',
          fileType: extracted.fileType,
          content: extracted.text,
          sizeBytes: extracted.effectiveSizeBytes,
          isSeeded: false,
          convertedFrom: extracted.convertedFrom,
          originalFilename: extracted.originalFilename,
          hasConvertedPdf,
        });

        res.status(201).json({ document: doc });
      } catch (innerErr) {
        next(innerErr);
      }
    });
  });

  app.get('/api/documents/:id/download', (req, res) => {
    const doc = vectorStore.getDocument(req.params.id);
    if (!doc || !doc.hasConvertedPdf) {
      res.status(404).json({
        error: 'Converted PDF not found for this document.',
        code: 'PDF_NOT_FOUND',
      });
      return;
    }

    const safePath = resolveSafeConvertedPath(doc.id);
    if (!safePath || !fs.existsSync(safePath)) {
      res.status(404).json({
        error: 'Converted PDF file is no longer available on disk.',
        code: 'PDF_FILE_MISSING',
      });
      return;
    }

    const safeDownloadName = doc.filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${safeDownloadName.endsWith('.pdf') ? safeDownloadName : `${safeDownloadName}.pdf`}"`
    );
    res.sendFile(safePath);
  });

  app.post('/api/documents/text', async (req, res, next) => {
    try {
      const parsed = textDocSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: parsed.error.issues[0]?.message || 'Invalid note payload.',
          code: 'VALIDATION_ERROR',
        });
        return;
      }

      const { title, category, content } = parsed.data;
      const slug = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 48);

      const doc = await indexDocumentContent({
        id: `doc-${crypto.randomUUID()}`,
        title,
        filename: `${slug || 'note'}.md`,
        category: category || 'Quick Note',
        fileType: 'note',
        content,
        sizeBytes: Buffer.byteLength(content, 'utf8'),
        isSeeded: false,
      });

      res.status(201).json({ document: doc });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/documents/reseed', async (_req, res, next) => {
    try {
      const added = await seedMissingStarterDocuments(false);
      res.json({ added, documents: vectorStore.getDocuments() });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/documents/:id', async (req, res) => {
    const deleted = await vectorStore.deleteDocument(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Document not found.', code: 'NOT_FOUND' });
      return;
    }
    await deleteConvertedPdf(req.params.id);
    res.json({ ok: true, id: req.params.id });
  });

  app.post('/api/ask', async (req, res) => {
    const startedAt = Date.now();
    const parsed = askSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid question request.',
        code: 'VALIDATION_ERROR',
      });
      return;
    }

    const { question, topK = DEFAULT_TOP_K } = parsed.data;
    const allDocs = vectorStore.getDocuments();
    if (allDocs.length === 0) {
      res.status(400).json({
        error: 'No documents are indexed yet. Upload a document or restore starter documents first.',
        code: 'NO_DOCUMENTS',
      });
      return;
    }

    const validDocMap = new Map(allDocs.map((d) => [d.id, d]));
    const selectedIds =
      parsed.data.docIds && parsed.data.docIds.length > 0
        ? parsed.data.docIds.filter((id) => validDocMap.has(id))
        : allDocs.map((d) => d.id);

    if (selectedIds.length === 0) {
      res.status(400).json({
        error: 'Select at least one document to search before asking a question.',
        code: 'NO_DOCUMENTS_SELECTED',
      });
      return;
    }

    const selectedTitles = selectedIds
      .map((id) => validDocMap.get(id)?.title)
      .filter((t): t is string => Boolean(t));

    // Step 1: Embed question using the same embedding model when configured
    const { embeddings: qEmbeds, method: queryEmbedMethod } = await generateEmbeddings([question]);
    const queryEmbedding = qEmbeds[0];
    const hasDenseVector = Array.isArray(queryEmbedding) && queryEmbedding.length > 0;
    const threshold = hasDenseVector ? HYBRID_THRESHOLD : LEXICAL_THRESHOLD;

    // Step 2: Retrieve top-K matching chunks strictly from selected documents
    const retrieved = vectorStore.searchChunks({
      query: question,
      queryEmbedding,
      docIds: selectedIds,
      topK,
      embeddingMethodUsed: queryEmbedMethod,
    });

    const topScore = retrieved[0]?.score ?? 0;

    // Check Sarvam AI credential configuration
    const config = getProviderConfiguration();
    if (!config.sarvam.configured) {
      const errMessage =
        'Sarvam AI is not configured on this server. Add SARVAM_API_KEY to your local .env file or hosting environment settings (no key values are exposed in the browser).';
      const errCode = 'SARVAM_KEY_MISSING';

      const record: QueryRecord = {
        id: `qry-${crypto.randomUUID()}`,
        question,
        answer: errMessage,
        grounded: false,
        status: 'error',
        providerRequested: 'sarvam',
        providerUsed: null,
        modelUsed: null,
        embeddingMethod: queryEmbedMethod,
        docIds: selectedIds,
        docTitles: selectedTitles,
        sources: retrieved,
        topScore,
        thresholdUsed: threshold,
        latencyMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
        errorCode: errCode,
      };
      await vectorStore.addQueryRecord(record);
      res.status(503).json({ error: errMessage, code: errCode, record });
      return;
    }

    // Step 3: Gate out clearly unrelated questions before calling generation model
    const relevantSources = retrieved.filter((s) => s.score >= threshold);
    if (relevantSources.length === 0) {
      const record: QueryRecord = {
        id: `qry-${crypto.randomUUID()}`,
        question,
        answer:
          'I could not find enough information in the selected documents to answer this question. Try selecting additional documents, uploading a relevant file, or rephrasing your question.',
        grounded: false,
        status: 'insufficient_context',
        providerRequested: 'sarvam',
        providerUsed: null,
        modelUsed: null,
        embeddingMethod: queryEmbedMethod,
        docIds: selectedIds,
        docTitles: selectedTitles,
        sources: retrieved,
        topScore,
        thresholdUsed: threshold,
        latencyMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
      };
      await vectorStore.addQueryRecord(record);
      res.json({ record });
      return;
    }

    // Step 4: Send question + retrieved context to Sarvam AI
    try {
      const result = await generateGroundedAnswer({
        question,
        sources: relevantSources,
      });

      const finalSources =
        result.grounded && result.citedSources.length > 0
          ? result.citedSources
              .map((idx) => relevantSources[idx - 1])
              .filter((s): s is (typeof relevantSources)[number] => Boolean(s))
          : relevantSources;

      const record: QueryRecord = {
        id: `qry-${crypto.randomUUID()}`,
        question,
        answer: result.answer,
        grounded: result.grounded,
        status: result.grounded ? 'answered' : 'insufficient_context',
        providerRequested: 'sarvam',
        providerUsed: result.providerUsed,
        modelUsed: result.modelUsed,
        embeddingMethod: queryEmbedMethod,
        docIds: selectedIds,
        docTitles: selectedTitles,
        sources: finalSources,
        topScore,
        thresholdUsed: threshold,
        latencyMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
      };

      await vectorStore.addQueryRecord(record);
      res.json({ record });
    } catch (err) {
      const statusCode = err instanceof ProviderConfigError ? err.statusCode : 502;
      const code = err instanceof ProviderConfigError ? err.code : 'PROVIDER_ERROR';
      const message =
        err instanceof ProviderConfigError
          ? err.message
          : 'The generation service could not complete this request. Please check your server configuration and try again.';

      const record: QueryRecord = {
        id: `qry-${crypto.randomUUID()}`,
        question,
        answer: message,
        grounded: false,
        status: 'error',
        providerRequested: 'sarvam',
        providerUsed: null,
        modelUsed: null,
        embeddingMethod: queryEmbedMethod,
        docIds: selectedIds,
        docTitles: selectedTitles,
        sources: relevantSources,
        topScore,
        thresholdUsed: threshold,
        latencyMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
        errorCode: code,
      };
      await vectorStore.addQueryRecord(record);
      res.status(statusCode).json({ error: message, code, record });
    }
  });

  app.get('/api/history', (_req, res) => {
    res.json({ history: vectorStore.getHistory() });
  });

  app.delete('/api/history', async (_req, res) => {
    await vectorStore.clearHistory();
    res.json({ ok: true });
  });

  // Unknown API route handler
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.', code: 'NOT_FOUND' });
  });

  // Global error handler — never leak credentials or stack traces to client
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof FileValidationError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof ProviderConfigError) {
      res.status(err.statusCode).json({ error: err.message, code: err.code });
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Malformed JSON request body.', code: 'INVALID_JSON' });
      return;
    }
    console.error('[Server Error]', scrubSecrets(err instanceof Error ? err.message : String(err)));
    res.status(500).json({
      error: 'An unexpected server error occurred. Please try again.',
      code: 'INTERNAL_ERROR',
    });
  });

  // Serve Vite dev middleware in development, built static bundle in production
  const isProduction = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    const cfg = getProviderConfiguration();
    const stats = vectorStore.getStats();
    console.log(
      `[NNDocs] Listening on http://localhost:${PORT} | Docs: ${stats.documentCount} | Chunks: ${stats.chunkCount} | Sarvam configured: ${cfg.sarvam.configured} | Gemini configured: ${cfg.gemini.configured}`
    );
  });
}

createApp().catch((err) => {
  console.error('[NNDocs] Failed to start:', scrubSecrets(err instanceof Error ? err.message : String(err)));
  process.exit(1);
});
