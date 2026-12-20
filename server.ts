import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { attachApiErrorHandler, createApiApp } from './server/app.ts';
import { getProviderConfiguration, scrubSecrets } from './server/aiProviders.ts';
import { vectorStore } from './server/vectorStore.ts';

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = await createApiApp();
  attachApiErrorHandler(app);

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

startServer().catch((err) => {
  console.error('[NNDocs] Failed to start:', scrubSecrets(err instanceof Error ? err.message : String(err)));
  process.exit(1);
});
