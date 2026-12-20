# NNDocs — RAG Knowledge Assistant

A full-stack Retrieval-Augmented Generation (RAG) web application built for document-grounded question answering with **Sarvam AI** and **Gemini** server-side integration, persistent vector storage, inline source citations, and safe credential handling.

## What It Does

Users can upload documents (`.pdf`, `.txt`, `.md`, `.csv`, `.json`) or paste raw text notes, choose which documents are included in the search scope, and ask natural-language questions. The server retrieves the most relevant sections, gates out unrelated questions, and calls the configured language model strictly on the retrieved excerpts—returning cited answers or explicitly stating when there is not enough information in the available sources.

Four starter sample documents are pre-indexed automatically on first boot so the application can be tested immediately after a fresh deployment or restart.

## Architecture & RAG Workflow

```text
Browser (React + Vite + Tailwind CSS)
  │
  │  HTTP JSON / Multipart (no API keys in browser)
  ▼
Express Server (server.ts)
  ├── 1. Extract   (server/extractor.ts: unpdf, TXT, MD, CSV, JSON validation)
  ├── 2. Chunk     (section-aware overlapping chunks: 680 chars, 120 overlap)
  ├── 3. Embed     (gemini-embedding-2 dense vectors + TF-IDF lexical terms)
  ├── 4. Persist   (server/vectorStore.ts -> atomic data/vector-store.json)
  ├── 5. Retrieve  (cosine similarity + IDF lexical overlap, scoped by docIds)
  ├── 6. Generate  (Sarvam AI via SARVAM_API_KEY)
  └── 7. Cite      (grounded JSON check + inline [Source N] excerpt cards)
```

## Technology Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide icons
- **Backend**: Express 4, Multer (in-memory upload validation), Zod, `unpdf`
- **AI Providers**: Sarvam AI Chat Completions API v2 (`sarvam-105b`) for answers and `@google/genai` (`gemini-embedding-2`) for vector embeddings
- **Persistence**: Atomic server-side JSON vector store (`data/vector-store.json`) storing documents, chunks, embeddings, and retrieval history

## Environment Variables (Names Only)

Copy `.env.example` to `.env` locally (never commit `.env` to Git):

| Variable Name | Scope | Purpose |
| :--- | :--- | :--- |
| `SARVAM_API_KEY` | Server only | Sarvam AI `api-subscription-key` credential |
| `SARVAM_MODEL` | Server only | Optional Sarvam chat model (default: `sarvam-105b`) |
| `SARVAM_API_URL` | Server only | Optional HTTPS Sarvam v2 chat completions URL (`https://api.sarvam.ai/v2/chat/completions`) |
| `GEMINI_API_KEY` | Server only | Vector embeddings (`gemini-embedding-2`, optional TF-IDF fallback) |
| `APP_URL` | Server only | Public URL injected by the hosting platform |

## Local Development

```bash
npm install
cp .env.example .env
# Add your SARVAM_API_KEY and/or GEMINI_API_KEY to .env
npm run dev
```

Open `http://localhost:3000`.

## Production Build

```bash
npm run build
NODE_ENV=production npm start
```

Configure the same environment variables in your hosting provider's private environment-variable settings.

## Verification Checklist

| Scenario | Expected Behavior |
| :--- | :--- |
| Answered question | Retrieves relevant chunks and returns a grounded answer with clickable `[Source N]` citations. |
| Uncovered question | Refuses to fabricate an answer and clearly states insufficient information. |
| Unsupported / empty file | Rejects the upload with a clear error message without crashing. |
| Missing or invalid API key | Returns a safe configuration error without revealing secret values. |
| Restart / fresh deploy | Starter and uploaded documents remain available in `data/vector-store.json`. |

## Known Limitations & Future Improvements

- File-backed JSON vector storage is ideal for small-to-medium corpora; for multi-user cloud deployments with thousands of PDFs, replace `server/vectorStore.ts` with a hosted vector database (e.g., PostgreSQL + `pgvector` or Qdrant) and object storage.
- Scanned image-only PDFs require OCR preprocessing before text extraction.
