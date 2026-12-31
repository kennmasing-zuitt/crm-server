import { type Request, type Response, Router } from 'express';

/**
 * The only way the visitor's AI key enters the server (graft 1): never a GraphQL variable, so a
 * coercion error can never quote it. POST /ai/key {provider, key, model} and POST /ai/key/clear,
 * both ai:use, session FULL, CSRF guarded (mounted by app.ts). Wave 4 (s-insights) fills them in;
 * until then they answer 501 NOT_IMPLEMENTED and read nothing from the body.
 */
export const aiKeyRouter = Router();

const notImplemented = (_req: Request, res: Response) => {
  res.status(501).json({
    error: { code: 'NOT_IMPLEMENTED', message: 'The AI key is not available yet.' },
  });
};

aiKeyRouter.post('/ai/key', notImplemented);
aiKeyRouter.post('/ai/key/clear', notImplemented);
