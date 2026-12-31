import { describe, expect, it } from 'vitest';

import type { AuditInput, RequestContext } from '../context.js';
import { guard } from '../guard.js';
import { createLimiters } from '../limits.js';
import type { FieldRule } from '../rules.js';

const ID = '64b000000000000000000001';
const RULE: FieldRule = {
  type: 'Mutation',
  field: 'setStatus',
  requires: { kind: 'permission', key: 'users:manage' },
  audit: 'users.set-status',
  limit: null,
};

function ctxOf(audit?: RequestContext['audit']) {
  const events: AuditInput[] = [];
  const ctx = {
    requestId: 'req-1',
    session: { id: 's1', userId: 'u1', stage: 'FULL' },
    principal: { id: 'u1' },
    permissions: new Set(['users:manage']),
    teamMemberIds: async () => ['u1'],
    audit:
      audit ??
      (async (event: AuditInput) => {
        events.push(event);
      }),
  } as unknown as RequestContext;
  return { ctx, events };
}

type Resolve = (parent: unknown, args: unknown, ctx: RequestContext) => Promise<unknown>;
const run = (resolve: Resolve, ctx: RequestContext) =>
  (guard(RULE, resolve as never, { limiters: createLimiters({}) }) as Resolve)(
    null,
    { id: ID },
    ctx,
  );

describe('guard: one audit row per call', () => {
  it("a resolver that writes the field's own action with meta leaves that row only", async () => {
    const { ctx, events } = ctxOf();
    await run(async (_p, _a, scoped) => {
      await scoped.audit({ action: 'users.set-status', outcome: 'SUCCESS', meta: { s: 1 } });
      return { id: ID };
    }, ctx);
    expect(events).toEqual([{ action: 'users.set-status', outcome: 'SUCCESS', meta: { s: 1 } }]);
  });

  it('a resolver that writes nothing gets the guard row; another action does not replace it', async () => {
    const { ctx, events } = ctxOf();
    await run(async () => ({ id: ID }), ctx);
    expect(events).toEqual([{ action: 'users.set-status', outcome: 'SUCCESS', targetId: ID }]);
    const other = ctxOf();
    await run(async (_p, _a, scoped) => {
      await scoped.audit({ action: 'security.denied-rank', outcome: 'DENIED', reason: 'RANK' });
      await scoped.audit({ action: 'users.set-status', outcome: 'FAILURE' });
      return { id: ID };
    }, other.ctx);
    expect(other.events.map((e) => `${e.action} ${e.outcome}`)).toEqual([
      'security.denied-rank DENIED',
      'users.set-status FAILURE',
      'users.set-status SUCCESS',
    ]);
  });

  it("the resolver sees the request's own context, and its failed write fails the call", async () => {
    const { ctx } = ctxOf(async () => {
      throw new Error('audit_events is unavailable');
    });
    let seen: unknown;
    const error = await run(async (_p, _a, scoped) => {
      seen = [scoped.requestId, scoped.principal?.id, await scoped.teamMemberIds()];
      await scoped.audit({ action: 'users.set-status', outcome: 'SUCCESS' });
      return { id: ID };
    }, ctx).catch((e: { code?: string }) => e.code);
    expect(seen).toEqual(['req-1', 'u1', ['u1']]);
    expect(error).toBe('INTERNAL_ERROR');
  });
});
