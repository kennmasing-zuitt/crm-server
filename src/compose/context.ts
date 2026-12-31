import { randomUUID } from 'node:crypto';

import type { Request, Response } from 'express';

import type { RequestContext } from '../core/graphql/context.js';
import type { RecordAccess } from '../core/ports.js';
import type { TimelineHook } from '../core/providers.js';
import {
  clearSessionCookie,
  readSessionToken,
  setSessionCookie,
} from '../core/http/sessionCookie.js';
import type { AuditPort } from '../mods/audit/index.js';
import type { AuthPort } from '../mods/auth/index.js';
import { searchPort, type SearchProviders } from '../mods/search/index.js';
import { usersPort } from '../mods/users/index.js';
import { toAuditRecord } from './auditSink.js';
import {
  customerTimelineFor,
  recordAccess,
  type RecordProviders,
  timelineFor,
} from './recordAccess.js';
import { recordProviders } from './records.js';
import { searchProviders } from './searchProviders.js';
import { timelineHooks } from './timelineHooks.js';

export interface ContextDeps {
  auth: AuthPort;
  audit: Pick<AuditPort, 'insert'>;
  /** Default: the frozen registries in src/compose. Tests pass their own. */
  records?: RecordProviders;
  search?: SearchProviders;
  timelineHooks?: readonly TimelineHook[];
}

/** Builds the per-request context: identity from the session cookie, then every port. */
export function contextBuilder(deps: ContextDeps) {
  const providers = deps.records ?? recordProviders;
  const searchers = deps.search ?? searchProviders;
  const hooks = deps.timelineHooks ?? timelineHooks;
  const customerTimeline = customerTimelineFor(hooks);
  return async ({ req, res }: { req: Request; res: Response }): Promise<RequestContext> => {
    const identity = await deps.auth.resolveRequest(readSessionToken(req));
    let team: Promise<string[]> | undefined;
    const ctx: RequestContext = {
      requestId: randomUUID(),
      ip: req.ip ?? '',
      userAgent: req.get('user-agent') ?? '',
      ...identity,
      teamMemberIds: () => {
        const id = identity.principal?.id;
        team ??= id ? usersPort.teamOf(id) : Promise.resolve([]);
        return team;
      },
      timeline: timelineFor(identity, hooks),
      customerTimeline,
      // Replaced right below: recordAccess needs the finished ctx as its caller.
      records: null as unknown as RecordAccess,
      search: (q, types, first) => searchPort.fanOut(ctx, searchers, q, types, first),
      audit: (event) => deps.audit.insert(toAuditRecord(ctx, event)),
      setSessionCookie: (token) => setSessionCookie(res, token),
      clearSessionCookie: () => clearSessionCookie(res),
    };
    ctx.records = recordAccess(ctx, providers);
    return ctx;
  };
}
