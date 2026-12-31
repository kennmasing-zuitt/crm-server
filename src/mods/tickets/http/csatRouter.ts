import express, { type ErrorRequestHandler, type Request, type Response, Router } from 'express';
import { RateLimiterMemory, RateLimiterRes } from 'rate-limiter-flexible';

import { AppError } from '../../../core/errors/AppError.js';
import type { TimelineWriter } from '../../../core/module.js';
import { parse } from '../../../shared/validation/parse.js';
import { SubmitCsatArgs } from '../dto/tickets.zod.js';
import { csatRequest, submitCsat } from '../service/csat.js';
import { type TicketDeps, ticketDeps } from '../service/deps.js';

/** Same window as @limit(bucket: AUTH): 10 calls a minute per IP, GET and POST together. */
export const CSAT_RATE = { points: 10, duration: 60 };
const STATUS: Partial<Record<string, number>> = {
  VALIDATION_ERROR: 400,
  CSAT_TOKEN_INVALID: 404,
  CSAT_ALREADY_SUBMITTED: 409,
};

function send(res: Response, status: number, code: string, message: string, extra = {}) {
  res.status(status).json({ errors: [{ message, extensions: { code, ...extra } }] });
}

/** AppError -> its code; anything else a bare INTERNAL_ERROR. Nothing is logged: the URL holds the token. */
function fail(res: Response, error: unknown) {
  if (error instanceof AppError) {
    const status = STATUS[error.code] ?? 400;
    return send(
      res,
      status,
      error.code,
      error.message,
      error.extra.fields ? { fields: error.extra.fields } : {},
    );
  }
  send(res, 500, 'INTERNAL_ERROR', 'Something went wrong on the server.');
}

/**
 * Public REST face of the CSAT survey (no session): GET /csat/:token with Accept: application/json
 * answers {ticketRef, subject, expiresAt}; POST /csat/:token {score, comment} answers {ok: true}. Same service and codes as the
 * csatRequest / submitCsat fields. Rate limited per IP; the token is never logged or echoed, and
 * errors never reach the app's error handler (it logs the path). `timeline` is the system writer
 * (graph.customerTimeline). app.ts mounts it behind the global rate limit, POST behind the CSRF guard.
 */
export function csatRoutes(
  timeline: TimelineWriter,
  deps: TicketDeps = ticketDeps,
  rate = CSAT_RATE,
): Router {
  const limiter = new RateLimiterMemory({ keyPrefix: 'csat', ...rate });
  const router = Router();
  const limited = async (req: Request, res: Response, next: () => void) => {
    try {
      await limiter.consume(req.ip ?? 'unknown');
      next();
    } catch (rejection) {
      const wait =
        rejection instanceof RateLimiterRes ? Math.ceil(rejection.msBeforeNext / 1000) : 60;
      res.setHeader('Retry-After', String(Math.max(1, wait)));
      send(res, 429, 'RATE_LIMITED', 'Too many attempts. Try again later.', {
        retryAfterSeconds: Math.max(1, wait),
      });
    }
  };
  // GET answers JSON only to a request that asks for it: a browser opening the survey link
  // (Accept: text/html) falls through to the client's /csat/:token page.
  const jsonOnly = (req: Request, _res: Response, next: (route?: 'route') => void) =>
    req.accepts(['html', 'json']) === 'json' ? next() : next('route');
  router.get('/csat/:token', jsonOnly, limited, async (req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const found = await csatRequest(String(req.params.token), deps);
      res.json({
        ticketRef: found.ticketRef,
        subject: found.subject,
        expiresAt: found.expiresAt.toISOString(),
      });
    } catch (error) {
      fail(res, error);
    }
  });
  router.post('/csat/:token', limited, express.json({ limit: '4kb' }), async (req, res) => {
    try {
      const body = (req.body ?? {}) as { score?: unknown; comment?: unknown };
      const input = parse(SubmitCsatArgs, {
        token: req.params.token,
        score: body.score,
        comment: body.comment,
      });
      await submitCsat(input, timeline, deps);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true });
    } catch (error) {
      fail(res, error);
    }
  });
  // Only body-parser errors reach here (handlers catch their own); never logged (raw body, path).
  const bodyError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    send(res, 400, 'VALIDATION_ERROR', 'The request body is not valid JSON.');
  };
  router.use(bodyError);
  return router;
}
