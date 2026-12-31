import { describe, expect, it, vi } from 'vitest';

import { FIXTURE_RESOLVERS, FIXTURE_SDL, NOTE_ID } from '../../../test/fixtures/sdl.js';
import { AppError } from '../../errors/AppError.js';
import type { AuditInput, RequestContext, SessionStage } from '../context.js';
import { guardResolvers } from '../guard.js';
import { createLimiters, type LimitConfig } from '../limits.js';
import { rulesFromSdl } from '../rules.js';

const KNOWN = new Set(['users:read', 'users:manage']);

function build(limits: Partial<LimitConfig> = {}, logError = vi.fn()) {
  const rules = rulesFromSdl(FIXTURE_SDL, KNOWN);
  return guardResolvers(rules, FIXTURE_RESOLVERS, { limiters: createLimiters(limits), logError });
}

function ctxOf(overrides: Partial<RequestContext> & { stage?: SessionStage } = {}) {
  const events: AuditInput[] = [];
  const { stage, ...rest } = overrides;
  const person = {
    id: '64a000000000000000000001',
    email: 'sales-rep@crm.local',
    roleKey: 'SALES_REP',
    name: { given: 'Antonio', family: 'Bautista' },
    team: 'NCR',
    lastSignInAt: null,
  };
  const ctx: RequestContext = {
    requestId: 'req-1',
    ip: '10.0.0.1',
    userAgent: 'vitest',
    session: stage ? { id: 's1', userId: person.id, stage } : null,
    principal: stage === 'FULL' ? person : null,
    permissions: new Set<string>(),
    scopes: new Map(),
    teamMemberIds: async () => [],
    timeline: { add: async () => Promise.reject(new Error('no')), addMany: async () => 0 },
    customerTimeline: { add: async () => Promise.reject(new Error('no')), addMany: async () => 0 },
    records: { canRead: async () => false, describe: async () => [] },
    search: async () => [],
    audit: async (event) => {
      events.push(event);
    },
    setSessionCookie: () => {},
    clearSessionCookie: () => {},
    ...rest,
  };
  return { ctx, events };
}

type Call = (parent: unknown, args: unknown, ctx: RequestContext, info: never) => Promise<unknown>;
const call = (guarded: ReturnType<typeof build>, type: 'Query' | 'Mutation', field: string) =>
  ((args: unknown, ctx: RequestContext) =>
    (guarded[type][field] as Call)(null, args, ctx, undefined as never)) as (
    args: unknown,
    ctx: RequestContext,
  ) => Promise<unknown>;

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
    return 'OK';
  } catch (error) {
    return error instanceof AppError ? error.code : `not an AppError: ${String(error)}`;
  }
};
describe('boot checks', () => {
  it('refuses a root field without @auth, naming the field', () => {
    const sdl = `${FIXTURE_SDL}\nextend type Query { forgotten: String! }`;
    expect(() => rulesFromSdl(sdl, KNOWN)).toThrow(/Query\.forgotten has no @auth directive/);
  });

  it('refuses a root field without a resolver, naming the field', () => {
    const rules = rulesFromSdl(FIXTURE_SDL, KNOWN);
    const query: Record<string, unknown> = { ...FIXTURE_RESOLVERS.Query };
    delete query.open;
    const deps = { limiters: createLimiters() };
    expect(() => guardResolvers(rules, { ...FIXTURE_RESOLVERS, Query: query }, deps)).toThrow(
      /Query\.open has no resolver/,
    );
  });

  it('refuses a resolver for a field the schema does not have', () => {
    const rules = rulesFromSdl(FIXTURE_SDL, KNOWN);
    const resolvers = {
      ...FIXTURE_RESOLVERS,
      Mutation: { ...FIXTURE_RESOLVERS.Mutation, x: () => 1 },
    };
    expect(() => guardResolvers(rules, resolvers, { limiters: createLimiters() })).toThrow(
      /Mutation\.x has a resolver but is not in the schema/,
    );
  });

  it('refuses an unknown permission key and an unknown stage', () => {
    expect(() => rulesFromSdl(FIXTURE_SDL, new Set(['users:read']))).toThrow(
      /Mutation\.write: @auth\(requires: "users:manage"\) is not a permission key/,
    );
    const sdl = `${FIXTURE_SDL}\nextend type Query { s: String! @auth(requires: "stage:HALF") }`;
    expect(() => rulesFromSdl(sdl, KNOWN)).toThrow(/unknown session stage/);
  });
});

describe('step 1: rate limit', () => {
  it('AUTH bucket refuses the call after the per-IP allowance with retryAfterSeconds', async () => {
    const guarded = build({ authPerIp: { points: 2, duration: 60 } });
    const limited = call(guarded, 'Mutation', 'limited');
    expect(await limited({}, ctxOf().ctx)).toBe('limited');
    expect(await limited({}, ctxOf().ctx)).toBe('limited');
    const error = await limited({}, ctxOf().ctx).catch((e: AppError) => e);
    expect(error).toMatchObject({ code: 'RATE_LIMITED' });
    expect((error as AppError).extra.retryAfterSeconds).toBeGreaterThan(0);
    expect(await limited({}, ctxOf({ ip: '10.0.0.2' }).ctx)).toBe('limited');
  });

  it('AUTH bucket also counts per email across IPs', async () => {
    const guarded = build({ authPerEmail: { points: 1, duration: 900 } });
    const limited = call(guarded, 'Mutation', 'limited');
    const args = { input: { email: ' Super-Admin@crm.local ' } };
    expect(await limited(args, ctxOf({ ip: '10.0.0.3' }).ctx)).toBe('limited');
    expect(
      await codeOf(
        limited({ input: { email: 'super-admin@crm.local' } }, ctxOf({ ip: '10.0.0.4' }).ctx),
      ),
    ).toBe('RATE_LIMITED');
  });

  it('SENSITIVE bucket counts per session', async () => {
    const guarded = build({ sensitivePerSession: { points: 1, duration: 60 } });
    const sensitive = call(guarded, 'Mutation', 'sensitive');
    const first = ctxOf({ stage: 'FULL' }).ctx;
    expect(await sensitive({}, first)).toBe('sensitive');
    expect(await codeOf(sensitive({}, first))).toBe('RATE_LIMITED');
    const other = ctxOf({ stage: 'FULL' }).ctx;
    other.session = { id: 's2', userId: 'u2', stage: 'FULL' };
    expect(await sensitive({}, other)).toBe('sensitive');
  });
});

describe('step 2: session and stage', () => {
  it('public passes signed out; everything else is UNAUTHENTICATED signed out', async () => {
    const guarded = build();
    const { ctx } = ctxOf();
    expect(await call(guarded, 'Query', 'open')({}, ctx)).toBe('open');
    for (const [type, field] of [
      ['Query', 'anySession'],
      ['Query', 'full'],
      ['Query', 'note'],
      ['Mutation', 'staged'],
    ] as const) {
      expect(await codeOf(call(guarded, type, field)({ id: NOTE_ID }, ctx))).toBe(
        'UNAUTHENTICATED',
      );
    }
  });

  it('stage:X needs exactly that stage', async () => {
    const guarded = build();
    const staged = call(guarded, 'Mutation', 'staged');
    expect(await staged({}, ctxOf({ stage: 'TOTP_CHALLENGE' }).ctx)).toBe('staged');
    expect(await codeOf(staged({}, ctxOf({ stage: 'TOTP_ENROLMENT' }).ctx))).toBe('WRONG_STAGE');
    expect(await codeOf(staged({}, ctxOf({ stage: 'FULL' }).ctx))).toBe('WRONG_STAGE');
  });

  it('session:full and permission keys refuse a pre-FULL session; session:any accepts it', async () => {
    const guarded = build();
    const { ctx } = ctxOf({ stage: 'TOTP_CHALLENGE', permissions: new Set(['users:read']) });
    expect(await codeOf(call(guarded, 'Query', 'full')({}, ctx))).toBe('UNAUTHENTICATED');
    expect(await codeOf(call(guarded, 'Query', 'note')({ id: NOTE_ID }, ctx))).toBe(
      'UNAUTHENTICATED',
    );
    expect(await call(guarded, 'Query', 'anySession')({}, ctx)).toBe('any');
  });
});

describe('step 3: permission', () => {
  it('FORBIDDEN without the key, audited DENIED with reason PERMISSION (graft 7)', async () => {
    const guarded = build();
    const { ctx, events } = ctxOf({ stage: 'FULL' });
    expect(await codeOf(call(guarded, 'Query', 'note')({ id: NOTE_ID }, ctx))).toBe('FORBIDDEN');
    expect(events).toEqual([
      {
        action: 'security.denied-permission',
        outcome: 'DENIED',
        reason: 'PERMISSION',
        category: 'SECURITY',
        targetType: 'RECORD',
        targetId: NOTE_ID,
        meta: { field: 'Query.note', key: 'users:read' },
      },
    ]);
  });

  it('a field without @audit is audited on refusal too, and a malformed id is not stored', async () => {
    const guarded = build();
    const { ctx, events } = ctxOf({ stage: 'FULL' });
    expect(await codeOf(call(guarded, 'Mutation', 'write')({ id: 'x' }, ctx))).toBe('FORBIDDEN');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ reason: 'PERMISSION', targetId: undefined });
  });
});

describe('step 4: resolve and audit', () => {
  const allowed = {
    stage: 'FULL' as const,
    permissions: new Set(['users:read', 'users:manage']),
  };

  it('writes one SUCCESS event with the target id', async () => {
    const guarded = build();
    const { ctx, events } = ctxOf(allowed);
    await call(guarded, 'Query', 'note')({ id: NOTE_ID }, ctx);
    expect(events).toEqual([{ action: 'users.view', outcome: 'SUCCESS', targetId: NOTE_ID }]);
  });

  it('stores the ids of a list result', async () => {
    const guarded = build();
    const { ctx, events } = ctxOf(allowed);
    await call(guarded, 'Query', 'notes')({}, ctx);
    expect(events[0]).toMatchObject({
      action: 'users.search',
      targetIds: [NOTE_ID, '64b000000000000000000002'],
      meta: { count: 2 },
    });
  });

  it('fails closed: when the audit write fails the result is discarded (INTERNAL_ERROR)', async () => {
    const logError = vi.fn();
    const guarded = build({}, logError);
    const { ctx } = ctxOf({
      ...allowed,
      audit: async () => {
        throw new Error('audit_events is unavailable');
      },
    });
    const error = await call(
      guarded,
      'Query',
      'note',
    )({ id: NOTE_ID }, ctx).catch((e: AppError) => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'INTERNAL_ERROR', requestId: 'req-1' });
    expect((error as AppError).message).not.toMatch(/audit_events/);
    expect(logError).toHaveBeenCalledOnce();
  });

  it('turns an unexpected error into INTERNAL_ERROR without its message', async () => {
    const logError = vi.fn();
    const guarded = build({}, logError);
    const error = await call(
      guarded,
      'Query',
      'boom',
    )({}, ctxOf(allowed).ctx).catch((e: AppError) => e);
    expect(error).toMatchObject({ code: 'INTERNAL_ERROR', requestId: 'req-1' });
    expect((error as AppError).message).not.toMatch(/E11000|users/);
    expect(logError).toHaveBeenCalledOnce();
  });
});
