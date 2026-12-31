import { Types } from 'mongoose';

import { makeAuditEvent } from '../../../test/factories/security.js';

const FIELDS = `items { id at category action outcome actorId actorName actorRoleLabel targetType
  targetId targetLabel ip } total page pageSize`;
const ARGS = '($filter: AuditFilter, $page: Int, $pageSize: Int)';
const PASS = '(filter: $filter, page: $page, pageSize: $pageSize)';
export const AUDIT = `query ${ARGS} { auditEvents${PASS} { ${FIELDS} } }`;
export const SECURITY = `query ${ARGS} { securityAuditEvents${PASS} { ${FIELDS} } }`;
export const ACTIVITY = `query ($page: Int, $pageSize: Int) {
  myAccountActivity(page: $page, pageSize: $pageSize) { ${FIELDS} } }`;

export interface EventData {
  id: string;
  at: string;
  category: string;
  action: string;
  outcome: string;
  actorId: string | null;
  actorName: string | null;
  actorRoleLabel: string | null;
  targetType: string | null;
  targetId: string | null;
  targetLabel: string | null;
  ip: string | null;
}
export interface PageData {
  items: EventData[];
  total: number;
  page: number;
  pageSize: number;
}

export const oid = (id?: string) => (id ? new Types.ObjectId(id) : new Types.ObjectId());
export const T0 = Date.parse('2026-11-17T01:00:00.000Z');
export const HOUR = 60 * 60 * 1000;
export const at = (hours: number) => new Date(T0 + hours * HOUR);

export interface World {
  admin: Types.ObjectId;
  rep: Types.ObjectId;
  ids: Record<string, string>;
}

/** Eight sign-in and account events, one hour apart from T0, covering every outcome. */
export async function seedWorld(): Promise<World> {
  const admin = oid();
  const rep = oid();
  const byAdmin = { actorId: admin, actorName: 'Angelica Reyes', actorRoleKey: 'SUPPORT_ADMIN' };
  const byRep = { actorId: rep, actorName: 'Carmela Villanueva', actorRoleKey: 'SALES_REP' };
  const events = {
    signIn: { ...byRep, category: 'AUTH', action: 'auth.sign-in' },
    badCode: { ...byRep, category: 'AUTH', action: 'auth.totp', outcome: 'FAILURE' },
    reset: {
      ...byAdmin,
      category: 'ACCOUNT',
      action: 'users.reset-totp',
      targetType: 'USER',
      targetId: rep,
      ip: '100.64.0.12',
      userAgent: 'Mozilla/5.0',
      meta: { targetLabel: 'Carmela Villanueva' },
    },
    denied: { ...byAdmin, category: 'ACCOUNT', action: 'users.create', outcome: 'DENIED' },
    view: {
      ...byAdmin,
      category: 'ACCOUNT',
      action: 'users.view',
      targetType: 'USER',
      targetId: oid(),
    },
    signOut: { ...byRep, category: 'AUTH', action: 'auth.sign-out' },
    unlock: {
      ...byAdmin,
      category: 'ACCOUNT',
      action: 'users.unlock',
      targetType: 'USER',
      targetId: rep,
    },
    stranger: {
      ...{ actorId: undefined, actorName: undefined, actorRoleKey: undefined },
      category: 'AUTH',
      action: 'auth.sign-in',
      outcome: 'FAILURE',
      meta: { code: 'INVALID_CREDENTIALS' },
    },
  } as const;
  const ids: Record<string, string> = {};
  let hour = 0;
  for (const [name, fields] of Object.entries(events)) {
    ids[name] = (await makeAuditEvent({ ...fields, at: at(hour) } as never)).id;
    hour += 1;
  }
  return { admin, rep, ids };
}
