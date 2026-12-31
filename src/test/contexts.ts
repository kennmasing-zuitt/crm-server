import type { AuditInput, RequestContext } from '../core/graphql/context.js';
import type { SeedContext } from '../core/module.js';

const refuse = () => {
  throw new Error('not available in this test context');
};

/**
 * A RequestContext for unit tests that call guards or services directly. Every port refuses
 * unless the test passes its own. `events` collects ctx.audit calls.
 */
export function fakeContext(overrides: Partial<RequestContext> = {}) {
  const events: AuditInput[] = [];
  const ctx: RequestContext = {
    requestId: 'req-test',
    ip: '10.0.0.1',
    userAgent: 'vitest',
    session: null,
    principal: null,
    permissions: new Set<string>(),
    scopes: new Map(),
    teamMemberIds: async () => [],
    timeline: { add: refuse, addMany: refuse },
    customerTimeline: { add: refuse, addMany: refuse },
    records: { canRead: async () => false, describe: async () => [] },
    search: async () => [],
    audit: async (event) => {
      events.push(event);
    },
    setSessionCookie: () => {},
    clearSessionCookie: () => {},
    ...overrides,
  };
  return { ctx, events };
}

/** A SeedContext whose secrets land in `secrets` (never on disk) and whose log is silent. */
export function fakeSeedContext(overrides: Partial<SeedContext> = {}) {
  const secrets: string[] = [];
  const lines: string[] = [];
  const ctx: SeedContext = {
    demoPassword: 'demo password para sa pagsubok',
    totpRoot: 'seed-totp-root-for-tests-only-0001',
    now: new Date(),
    log: (line) => lines.push(line),
    secret: (line) => secrets.push(line),
    timelineAs: () => ({ add: refuse, addMany: refuse }),
    seedCaller: fakeContext().ctx,
    describe: async () => [],
    ...overrides,
  };
  return { ctx, secrets, lines };
}
