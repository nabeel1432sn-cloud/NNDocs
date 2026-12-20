import type { IncomingMessage, ServerResponse } from 'node:http';
import type express from 'express';
import { attachApiErrorHandler, createApiApp } from '../server/app.ts';

let appPromise: Promise<express.Express> | null = null;

function getApp(): Promise<express.Express> {
  if (!appPromise) {
    appPromise = createApiApp().then((app) => {
      attachApiErrorHandler(app);
      return app;
    });
  }
  return appPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const app = await getApp();
  app(req as unknown as express.Request, res as unknown as express.Response);
}
