import { type Request, type Response, Router } from 'express';

import { AppError } from '../../../core/errors/AppError.js';
import type { ErrorCode } from '../../../core/errors/codes.js';
import type { RequestContext } from '../../../core/graphql/context.js';
import { logger } from '../../../core/log/logger.js';
import { parseKeyBody } from '../dto/key.js';
import { forget, setKey } from '../service/keyStore.js';
import { SecretKey } from '../service/secretKey.js';
import { type AiStatusDto, NO_KEY } from '../service/status.js';

/** graph.context from src/compose/graph.ts: the same identity GraphQL resolvers get. */
export type ContextBuilder = (args: { req: Request; res: Response }) => Promise<RequestContext>;

export const AI_KEY_PERMISSION = 'ai:use';

const STATUS: Partial<Record<ErrorCode, number>> = {
  VALIDATION_ERROR: 400,
  UNAUTHENTICATED: 401,
  WRONG_STAGE: 403,
  FORBIDDEN: 403,
};

/** The error shape /graphql and the HTTP guards already use. Fixed messages only. */
function refuse(res: Response, error: AppError): void {
  const fields = error.extra.fields ? { fields: error.extra.fields } : {};
  res.status(STATUS[error.code] ?? 500).json({
    errors: [{ message: error.message, extensions: { code: error.code, ...fields } }],
  });
}

/** Session FULL and ai:use, as the GraphQL guard checks them; a refusal is audited. */
async function gate(ctx: RequestContext, path: string): Promise<void> {
  if (!ctx.session) throw new AppError('UNAUTHENTICATED', 'Sign in to continue.');
  if (!ctx.principal) {
    throw new AppError('WRONG_STAGE', 'This step is not available at this point of sign-in.');
  }
  if (ctx.permissions.has(AI_KEY_PERMISSION)) return;
  await ctx
    .audit({
      action: 'security.denied-permission',
      outcome: 'DENIED',
      reason: 'PERMISSION',
      category: 'SECURITY',
      meta: { field: path, key: AI_KEY_PERMISSION },
    })
    .catch(() => {});
  throw new AppError('FORBIDDEN', 'You do not have access to this.');
}

type Action = (sessionId: string, body: unknown) => AiStatusDto;

const set: Action = (sessionId, body) => {
  const parsed = parseKeyBody(body);
  if ('fields' in parsed) {
    throw new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
      fields: parsed.fields,
    });
  }
  const { provider, model, key } = parsed.value;
  setKey(sessionId, { provider, model, key: new SecretKey(key) });
  return { available: true, provider, model };
};

const clear: Action = (sessionId) => {
  forget(sessionId);
  return NO_KEY;
};

/**
 * The only way the visitor's AI key enters the server (graft 1): never a GraphQL variable, so a
 * coercion error can never quote it. POST /ai/key {provider, key, model?} and POST /ai/key/clear.
 * app.ts runs the rate limit, the CSRF guard and the 4 KB JSON parser first; this checks the
 * session (FULL) and ai:use. The answer is the status only: {status: {available, provider,
 * model}}. The key is never echoed, logged or written anywhere but the in-memory key store.
 */
export function aiKeyRoutes(context: ContextBuilder): Router {
  const router = Router();
  const handle = (action: Action) => async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const ctx = await context({ req, res });
      await gate(ctx, req.path);
      res.json({ status: action(ctx.session!.id, req.body) });
    } catch (error) {
      if (error instanceof AppError) return refuse(res, error);
      // The error may come from anywhere: only its class name is logged, never its text.
      logger.error('ai key route failed', {
        path: req.path,
        failure: error instanceof Error ? error.name : 'unknown',
      });
      refuse(res, new AppError('INTERNAL_ERROR', 'Something went wrong on the server.'));
    }
  };
  router.post('/ai/key', handle(set));
  router.post('/ai/key/clear', handle(clear));
  return router;
}

/**
 * What app.ts mounts until it mounts aiKeyRoutes(graph.context) instead (Requests for Staff in
 * crm-work/reports/w4-s-insights.md). Without a request context it cannot tell who is calling,
 * so it refuses every call with INTERNAL_ERROR and reads nothing from the body.
 */
export const aiKeyRouter = aiKeyRoutes(async () => {
  throw new Error('the AI key route has no request context');
});
