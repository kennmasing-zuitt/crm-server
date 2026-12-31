import { Types } from 'mongoose';

import type { Principal } from '../../core/graphql/context.js';
import type { PortCaller, Scope, TimelineEntry } from '../../core/module.js';
import { fakeContext } from '../contexts.js';

let counter = 0;

/**
 * A signed-in caller for port tests: holds `keys` with `scope` (default ALL) and nothing else.
 * Each call is a distinct person (own id, own email). Audit events land in `events`.
 */
export function makeCaller(keys: readonly string[], scope: Scope = 'ALL') {
  counter += 1;
  const principal: Principal = {
    id: new Types.ObjectId().toString(),
    email: `caller${counter}@crm.local`,
    roleKey: 'SALES_MANAGER',
    name: { given: 'Lorna', family: `Aquino ${counter}` },
    team: 'NCR',
    lastSignInAt: null,
  };
  const { ctx, events } = fakeContext({
    principal,
    permissions: new Set(keys),
    scopes: new Map(keys.map((key) => [key, scope])),
    teamMemberIds: async () => [principal.id],
  });
  const caller: PortCaller = ctx;
  return { caller, principal, events };
}

/** A caller with no permission key at all (a port must answer its "none" case). */
export const makeKeylessCaller = () => makeCaller([]);

/** An id no collection holds. */
export const unknownId = () => new Types.ObjectId().toString();

/** A stored timeline entry pointing at records nobody has (hooks must do nothing). */
export function makeTimelineEntry(overrides: Partial<TimelineEntry> = {}): TimelineEntry {
  const subject = { type: 'ACTIVITY' as const, id: unknownId(), title: 'Tawag kay G. Reyes' };
  return {
    id: unknownId(),
    kind: 'CALL_LOGGED',
    subject,
    refs: [
      subject,
      { type: 'DEAL', id: unknownId(), title: 'Ayala Land renewal' },
      { type: 'CONTACT', id: unknownId(), title: 'Jose Reyes' },
      { type: 'COMPANY', id: unknownId(), title: 'Ayala Land' },
      { type: 'TICKET', id: unknownId(), title: 'TCK-26-0000001-4 Login problem' },
    ],
    summary: 'Call logged',
    at: new Date(Date.UTC(2026, 11, 28, 2, 0, 0)),
    actorId: unknownId(),
    actorName: 'Lorna Aquino',
    meta: { direction: 'OUT', callOutcome: 'CONNECTED' },
    ...overrides,
  };
}
