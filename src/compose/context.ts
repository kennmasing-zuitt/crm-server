import { randomUUID } from 'node:crypto';

import type { Request, Response } from 'express';

import type { RequestContext } from '../core/graphql/context.js';
import {
  clearSessionCookie,
  readSessionToken,
  setSessionCookie,
} from '../core/http/sessionCookie.js';
import type { AuditPort } from '../mods/audit/index.js';
import type { AuthPort } from '../mods/auth/index.js';
import { toAuditRecord } from './auditSink.js';

export interface ContextDeps {
  auth: AuthPort;
  audit: Pick<AuditPort, 'insert'>;
}

/** Builds the per-request context: identity from the session cookie, plus the audit sink. */
export function contextBuilder(deps: ContextDeps) {
  return async ({ req, res }: { req: Request; res: Response }): Promise<RequestContext> => {
    const identity = await deps.auth.resolveRequest(readSessionToken(req));
    const ctx: RequestContext = {
      requestId: randomUUID(),
      ip: req.ip ?? '',
      userAgent: req.get('user-agent') ?? '',
      ...identity,
      audit: (event) => deps.audit.insert(toAuditRecord(ctx, event)),
      setSessionCookie: (token) => setSessionCookie(res, token),
      clearSessionCookie: () => clearSessionCookie(res),
    };
    return ctx;
  };
}
