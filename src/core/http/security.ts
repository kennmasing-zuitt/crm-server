import type { ErrorRequestHandler, RequestHandler, Response } from 'express';

import { env } from '../config/env.js';
import type { ErrorCode } from '../errors/codes.js';
import type { Limiters } from '../graphql/limits.js';
import { logger } from '../log/logger.js';

export const CLIENT_HEADER = 'x-crm-client';
export const CLIENT_HEADER_VALUE = 'web';
export const JSON_BODY_LIMIT = '100kb';

/** A refusal before GraphQL runs, in the same error shape the client already reads. */
function refuse(res: Response, status: number, code: ErrorCode, message: string, extra = {}) {
  res.status(status).json({ errors: [{ message, extensions: { code, ...extra } }] });
}

/**
 * CSRF, beyond SameSite=Strict (graft 5): POST only; Content-Type application/json (a cross-site
 * form cannot send it without a preflight); a custom header a cross-site form cannot send; an
 * Origin that, when the browser sends one, must be the configured client origin; and a
 * Sec-Fetch-Site that, when sent, must be same-origin. Used on /graphql and every JSON route
 * (/ai/key*, /csat).
 */
export const csrfGuard: RequestHandler = (req, res, next) => {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return refuse(res, 405, 'FORBIDDEN', 'Use POST.');
  }
  if (!req.is('application/json')) {
    return refuse(res, 415, 'FORBIDDEN', 'Send the request as application/json.');
  }
  if (req.get(CLIENT_HEADER) !== CLIENT_HEADER_VALUE) {
    return refuse(res, 403, 'FORBIDDEN', `Missing ${CLIENT_HEADER} header.`);
  }
  const origin = req.get('origin');
  if (origin !== undefined && origin !== env.APP_ORIGIN) {
    return refuse(res, 403, 'FORBIDDEN', 'Request origin is not allowed.');
  }
  const site = req.get('sec-fetch-site');
  if (site !== undefined && site !== 'same-origin') {
    return refuse(res, 403, 'FORBIDDEN', 'Cross-site requests are not allowed.');
  }
  next();
};

/** Every /graphql request, per IP. */
export function globalRateLimit(limiters: Limiters): RequestHandler {
  return async (req, res, next) => {
    const wait = await limiters.consumeGlobal(req.ip ?? 'unknown');
    if (wait === null) return next();
    res.setHeader('Retry-After', String(wait));
    refuse(res, 429, 'RATE_LIMITED', 'Too many requests. Try again later.', {
      retryAfterSeconds: wait,
    });
  };
}

/**
 * Malformed or oversized JSON bodies; anything else is an internal error with no detail. Graft 2:
 * the error object is never logged or echoed, because body-parser errors carry the raw request
 * body (passwords, codes, keys). Only its type and status are logged.
 */
export const bodyErrors: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) return next(error);
  const { type, status } = error as { type?: unknown; status?: unknown };
  if (type === 'entity.too.large') {
    return refuse(res, 413, 'VALIDATION_ERROR', 'The request is too large.');
  }
  if (type === 'entity.parse.failed') {
    return refuse(res, 400, 'VALIDATION_ERROR', 'The request body is not valid JSON.');
  }
  logger.error('request failed before GraphQL', {
    path: req.path,
    type: typeof type === 'string' ? type : null,
    status: typeof status === 'number' ? status : null,
  });
  refuse(res, 500, 'INTERNAL_ERROR', 'Something went wrong on the server.');
};
