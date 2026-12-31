import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

import express, { type Express } from 'express';

/**
 * Serves the built client from `dir` (CLIENT_DIST), same origin as /graphql, so no CORS.
 * Unknown GET paths fall back to index.html: the client router owns them.
 */
export function mountClient(app: Express, dir: string): void {
  const root = resolve(dir);
  const index = join(root, 'index.html');
  if (!existsSync(index)) {
    throw new Error(`CLIENT_DIST=${dir} has no index.html. Build the client first, or unset it.`);
  }
  app.use(express.static(root, { index: false, maxAge: '1h' }));
  app.use((req, res, next) => {
    const wantsPage = req.method === 'GET' || req.method === 'HEAD';
    if (!wantsPage || req.path.startsWith('/graphql')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    // `root` keeps the dotfile check on the file name only (the folder may be under ~/.something).
    res.sendFile('index.html', { root });
  });
}
