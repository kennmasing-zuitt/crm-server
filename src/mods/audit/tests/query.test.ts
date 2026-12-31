import { beforeAll, describe, expect, it } from 'vitest';

import { makeAuditEvent } from '../../../test/factories/security.js';
import { newClient, useTestApp } from '../../../test/harness.js';
import { type SignedIn, signedInAs } from '../../../test/session.js';
import { type PermissionKey, ROLE_KEYS, rolesPort } from '../../roles/index.js';
import { AuditEventModel } from '../db/auditEvent.model.js';
import {
  ACTIVITY,
  at,
  AUDIT,
  type EventData,
  oid,
  type PageData,
  SECURITY,
  seedWorld,
  type World,
} from './helpers.js';

const { app } = useTestApp();
let world: World;
let superAdmin: SignedIn;
let support: SignedIn;

beforeAll(async () => {
  world = await seedWorld();
  superAdmin = await signedInAs(app(), 'SUPER_ADMIN');
  support = await signedInAs(app(), 'SUPPORT_ADMIN');
});

const names = (ids: string[]) =>
  ids.map((id) => Object.entries(world.ids).find(([, value]) => value === id)?.[0] ?? id);
async function all(filter: Record<string, unknown> = {}, paging: Record<string, number> = {}) {
  const res = await superAdmin.client.gql<{ auditEvents: PageData }>(AUDIT, { filter, ...paging });
  if (!res.data) throw new Error(JSON.stringify(res.errors));
  return res.data.auditEvents;
}
async function security(filter: Record<string, unknown> = {}) {
  const res = await support.client.gql<{ securityAuditEvents: PageData }>(SECURITY, { filter });
  if (!res.data) throw new Error(JSON.stringify(res.errors));
  return res.data.securityAuditEvents;
}
const seeded = (page: PageData) =>
  names(page.items.map((e) => e.id).filter((id) => names([id])[0] !== id));

describe('audit permission matrix', () => {
  const FIELDS: { name: string; doc: string; key: PermissionKey | null }[] = [
    { name: 'auditEvents', doc: AUDIT, key: 'audit:read' },
    { name: 'securityAuditEvents', doc: SECURITY, key: 'audit:read-security' },
    { name: 'myAccountActivity', doc: ACTIVITY, key: null },
  ];
  for (const field of FIELDS) {
    it.each(ROLE_KEYS)(`${field.name} as %s`, async (roleKey) => {
      const caller = await signedInAs(app(), roleKey);
      const res = await caller.client.gql(field.doc);
      const allowed = field.key === null || rolesPort.permissionsFor(roleKey).includes(field.key);
      expect(res.code, JSON.stringify(res.errors)).toBe(allowed ? null : 'FORBIDDEN');
    });
    it(`${field.name} signed out is UNAUTHENTICATED`, async () => {
      expect((await newClient(app()).gql(field.doc)).code).toBe('UNAUTHENTICATED');
    });
  }
  it('only the Super Admin reads everything; the Support Admin reads the security scope', () => {
    const holders = (key: PermissionKey) =>
      ROLE_KEYS.filter((roleKey) => rolesPort.permissionsFor(roleKey).includes(key));
    expect(holders('audit:read')).toEqual(['SUPER_ADMIN']);
    expect(holders('audit:read-security')).toEqual(['SUPER_ADMIN', 'SUPPORT_ADMIN']);
  });
});

describe('auditEvents', () => {
  it('returns every event, newest first, with snapshots and labels and no user agent', async () => {
    const page = await all({ to: at(7).toISOString() });
    expect(seeded(page)).toEqual([
      'stranger',
      'unlock',
      'signOut',
      'view',
      'denied',
      'reset',
      'badCode',
      'signIn',
    ]);
    expect(page).toMatchObject({ total: 8, page: 1, pageSize: 50 });
    const reset = page.items.find((e) => e.id === world.ids.reset) as EventData;
    expect(reset).toMatchObject({
      at: at(2).toISOString(),
      category: 'ACCOUNT',
      action: 'users.reset-totp',
      outcome: 'SUCCESS',
      actorId: String(world.admin),
      actorName: 'Angelica Reyes',
      actorRoleLabel: 'Support Admin',
      targetType: 'USER',
      targetId: String(world.rep),
      targetLabel: 'Carmela Villanueva',
      ip: '100.64.0.12',
    });
    expect(JSON.stringify(page)).not.toContain('Mozilla');
    const stranger = page.items.find((e) => e.id === world.ids.stranger);
    expect(stranger).toMatchObject({ actorId: null, actorName: null, actorRoleLabel: null });
  });

  it.each([
    [
      'date range (both ends inclusive)',
      () => ({ from: at(2), to: at(4) }),
      ['view', 'denied', 'reset'],
    ],
    ['from only', () => ({ from: at(6) }), ['stranger', 'unlock']],
    ['category', () => ({ category: 'AUTH' }), ['stranger', 'signOut', 'badCode', 'signIn']],
    ['actor', () => ({ actorId: String(world.admin) }), ['unlock', 'view', 'denied', 'reset']],
    ['outcome', () => ({ outcome: 'DENIED' }), ['denied']],
    ['action', () => ({ action: 'auth.sign-in' }), ['stranger', 'signIn']],
    [
      'category + actor + date range',
      () => ({ category: 'ACCOUNT', actorId: String(world.admin), from: at(3) }),
      ['unlock', 'view', 'denied'],
    ],
    ['an empty range', () => ({ from: at(5), to: at(1) }), []],
  ])('filters by %s', async (_name, filter, expected) => {
    const page = await all({ to: at(7), ...filter() });
    expect(seeded(page)).toEqual(expected);
    expect(page.total).toBe(expected.length);
  });

  it('pages: page 2 of size 3 holds the 4th to 6th newest; total is the whole match', async () => {
    const page = await all({ to: at(7) }, { page: 2, pageSize: 3 });
    expect(page).toMatchObject({ total: 8, page: 2, pageSize: 3 });
    expect(seeded(page)).toEqual(['view', 'denied', 'reset']);
    expect((await all({ to: at(7) }, { page: 4, pageSize: 3 })).items).toEqual([]);
  });

  it.each([
    ['pageSize 0', {}, { pageSize: 0 }],
    ['pageSize 101', {}, { pageSize: 101 }],
    ['page 0', {}, { page: 0 }],
    ['a malformed actor id', { actorId: '{"$ne":null}' }, {}],
    ['an action over 60 characters', { action: 'a'.repeat(61) }, {}],
  ])('rejects %s with VALIDATION_ERROR', async (_name, filter, paging) => {
    const res = await superAdmin.client.gql(AUDIT, { filter, ...paging });
    expect(res.code).toBe('VALIDATION_ERROR');
  });

  it('an unknown category is refused before the resolver runs', async () => {
    const res = await superAdmin.client.gql(AUDIT, { filter: { category: 'DATA' } });
    expect(res.code).toBe('BAD_USER_INPUT');
  });

  it('accepts pageSize 1 and 100 and an action of exactly 60 characters', async () => {
    expect((await all({ to: at(7) }, { pageSize: 1 })).items).toHaveLength(1);
    expect((await all({ to: at(7) }, { pageSize: 100 })).items).toHaveLength(8);
    expect((await all({ action: 'a'.repeat(60) })).total).toBe(0);
  });
});

describe('securityAuditEvents', () => {
  it('returns AUTH and ACCOUNT rows (every category there is until slice 0 adds data ones)', async () => {
    const page = await security({ to: at(7) });
    expect(page.total).toBe(8);
    for (const event of page.items) expect(['AUTH', 'ACCOUNT']).toContain(event.category);
    const narrowed = await security({ category: 'ACCOUNT', actorId: String(world.admin) });
    expect(seeded(narrowed)).toEqual(['unlock', 'view', 'denied', 'reset']);
  });
});

describe('myAccountActivity', () => {
  it("lists the caller's own sign-in events and changes made to their account, nothing else", async () => {
    const rep = await signedInAs(app(), 'SALES_REP');
    const me = oid(rep.user.id);
    const mine = await makeAuditEvent({ actorId: me, category: 'AUTH', action: 'auth.sign-in' });
    const onMe = await makeAuditEvent({
      actorId: world.admin,
      actorName: 'Angelica Reyes',
      actorRoleKey: 'SUPPORT_ADMIN',
      category: 'ACCOUNT',
      action: 'users.reset-totp',
      targetType: 'USER',
      targetId: me,
      at: new Date(Date.now() + 1000),
    });
    // Not my account activity: other people's events and changes to other accounts.
    await makeAuditEvent({ actorId: world.admin, action: 'users.view', targetId: oid() });
    await makeAuditEvent({ category: 'AUTH', action: 'auth.sign-in', actorId: oid() });

    const res = await rep.client.gql<{ myAccountActivity: PageData }>(ACTIVITY);
    const page = res.data!.myAccountActivity;
    expect(page.items.map((e) => e.id)).toEqual([onMe.id, mine.id]);
    expect(page).toMatchObject({ total: 2, page: 1, pageSize: 20 });
    expect(page.items[0]).toMatchObject({
      actorName: 'Angelica Reyes',
      actorRoleLabel: 'Support Admin',
    });
    const second = await rep.client.gql<{ myAccountActivity: PageData }>(ACTIVITY, {
      page: 2,
      pageSize: 1,
    });
    expect(second.data!.myAccountActivity.items.map((e) => e.id)).toEqual([mine.id]);
    expect((await rep.client.gql(ACTIVITY, { pageSize: 101 })).code).toBe('VALIDATION_ERROR');
  });
});

describe('audit_events is append-only', () => {
  it('update and delete through the model throw and the row is unchanged', async () => {
    const { id, doc } = await makeAuditEvent({ action: 'users.view' });
    const attempts: (() => PromiseLike<unknown>)[] = [
      () => AuditEventModel.updateOne({ _id: id }, { $set: { outcome: 'DENIED' } }),
      () => AuditEventModel.updateMany({}, { $set: { outcome: 'DENIED' } }),
      () => AuditEventModel.findByIdAndUpdate(id, { $set: { action: 'x.y' } }),
      () => AuditEventModel.replaceOne({ _id: id }, { at: new Date() }),
      () => AuditEventModel.deleteOne({ _id: id }),
      () => AuditEventModel.deleteMany({}),
      () => AuditEventModel.findByIdAndDelete(id),
      () => doc.deleteOne(),
      () => {
        doc.outcome = 'DENIED';
        return doc.save();
      },
    ];
    for (const attempt of attempts) {
      await expect(Promise.resolve().then(attempt)).rejects.toThrow(/append-only/);
    }
    const stored = await AuditEventModel.findById(id).lean();
    expect(stored).toMatchObject({ action: 'users.view', outcome: 'SUCCESS' });
  });
});
