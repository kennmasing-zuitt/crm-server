import mongoose, { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import { makeUser } from '../../../test/factories/users.js';
import { type GqlResult, newClient, useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs } from '../../../test/session.js';
import {
  ACCOUNT_BY_ID,
  type AccountData,
  accountInput,
  ACCOUNTS,
  auditEvents,
  CREATE,
  type CreateData,
  rawUser,
  SIGN_IN,
  UPDATE,
} from '../service/admin/tests/docs.js';

// Exactly the Account fields asked for: no hash, no sealed secret can ride along.
const ACCOUNT_KEYS = [
  'createdAt',
  'email',
  'id',
  'lastSignInAt',
  'lockedUntil',
  'mustChangePassword',
  'name',
  'roleKey',
  'roleLabel',
  'status',
  'team',
  'totpEnrolled',
];
const { app } = useTestApp();
const fieldsOf = (res: GqlResult<unknown>) =>
  (res.errors[0]?.extensions.fields ?? []) as { path: string; rule: string }[];
interface PageData {
  accounts: { total: number; page: number; pageSize: number; items: AccountData[] };
}

describe('createAccount', () => {
  it('creates a Sales Rep with a five-word temporary password that signs in to PASSWORD_CHANGE', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    const res = await gqlAs<CreateData>(admin, CREATE, {
      input: accountInput('  CVillanueva@CRM.local '),
    });
    expect(res.code).toBeNull();
    const { account, temporaryPassword } = res.data!.createAccount;
    expect(account).toMatchObject({
      email: 'cvillanueva@crm.local',
      roleKey: 'SALES_REP',
      roleLabel: 'Sales Rep',
      status: 'ACTIVE',
      name: { display: 'Carmela Villanueva' },
      totpEnrolled: false,
      mustChangePassword: true,
      lockedUntil: null,
      lastSignInAt: null,
    });
    expect(temporaryPassword.value).toMatch(/^[a-z]+(-[a-z]+){4}$/);
    const hours = (Date.parse(temporaryPassword.expiresAt) - Date.now()) / 3600000;
    expect(hours).toBeGreaterThan(71.9);
    expect(hours).toBeLessThanOrEqual(72);
    const stored = await rawUser(account.id);
    expect(String(stored?.createdBy)).toBe(admin.user.id);
    expect(stored?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(Object.values(stored ?? {}).map(String)).not.toContain(temporaryPassword.value);
    const signIn = await newClient(app()).gql(SIGN_IN, {
      email: account.email,
      password: temporaryPassword.value,
    });
    expect(signIn.data).toEqual({ signIn: { stage: 'PASSWORD_CHANGE' } });
  });

  it('a duplicate email, in any letter case, is EMAIL_TAKEN', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    const existing = await makeUser();
    const res = await gqlAs(admin, CREATE, { input: accountInput(existing.email.toUpperCase()) });
    expect(res.code).toBe('EMAIL_TAKEN');
  });

  it('an unknown role key is refused before the resolver runs', async () => {
    const admin = await signedInAs(app(), 'SUPER_ADMIN');
    const res = await gqlAs(admin, CREATE, {
      input: accountInput('ftorres@crm.local', 'CUSTOMER'),
    });
    expect(res.code).toBe('BAD_USER_INPUT');
    const users = mongoose.connection.collection('users');
    expect(await users.countDocuments({ email: 'ftorres@crm.local' })).toBe(0);
  });

  it('boundary values: name 60, suffix 10, a malformed email', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    const atLimit = await gqlAs(admin, CREATE, {
      input: {
        email: 'hangganan@crm.local',
        name: { given: 'A'.repeat(60), family: 'B'.repeat(60), suffix: 'C'.repeat(10) },
        roleKey: 'MARKETING',
      },
    });
    expect(atLimit.code).toBeNull();
    const over = await gqlAs(admin, CREATE, {
      input: {
        email: 'hindi-email',
        name: { given: 'A'.repeat(61), family: ' ', suffix: 'C'.repeat(11) },
        roleKey: 'MARKETING',
      },
    });
    expect(over.code).toBe('VALIDATION_ERROR');
    expect(
      fieldsOf(over)
        .map((f) => f.path)
        .sort(),
    ).toEqual(['input.email', 'input.name.family', 'input.name.given', 'input.name.suffix']);
  });
});

describe('accounts and account', () => {
  it('filters by role, status and search words, sorted by family name, paged', async () => {
    const admin = await signedInAs(app(), 'SUPPORT_ADMIN');
    const names = [
      ['Zenaida', 'Zamora'],
      ['Benigno', 'Abad'],
      ['Corazon', 'Lacson'],
    ] as const;
    for (const [given, family] of names) {
      await makeUser({
        roleKey: 'SALES_REP',
        fields: { name: { given, middle: 'Pagsubok', family } },
      });
    }
    const disabled = await makeUser({
      roleKey: 'SALES_REP',
      fields: {
        name: { given: 'Dionisio', middle: 'Pagsubok', family: 'Lacson' },
        status: 'DISABLED',
      },
    });
    const list = (filter: Record<string, unknown>, paging: Record<string, number> = {}) =>
      gqlAs<PageData>(admin, ACCOUNTS, { filter, ...paging }).then((res) => res.data!.accounts);

    const families = (await list({ search: 'a', roleKey: 'SALES_REP' })).items.map(
      (a) => a.name.family,
    );
    expect(families).toEqual([...families].sort((a, b) => a.localeCompare(b)));
    expect((await list({ search: 'lacson' })).items.map((a) => a.name.given)).toEqual([
      'Corazon',
      'Dionisio',
    ]);
    expect((await list({ search: 'LACSON  dio' })).items.map((a) => a.id)).toEqual([disabled.id]);
    expect((await list({ search: 'lacson', status: 'ACTIVE' })).total).toBe(1);
    expect((await list({ search: '.*' })).total).toBe(0);
    expect((await list({ roleKey: 'SUPPORT_ADMIN' })).items.map((a) => a.id)).toEqual([
      admin.user.id,
    ]);
    const second = await list(
      { search: 'pagsubok', roleKey: 'SALES_REP' },
      { page: 2, pageSize: 3 },
    );
    expect(second).toMatchObject({ total: 4, page: 2, pageSize: 3 });
    expect(second.items.map((a) => a.name.family)).toEqual(['Zamora']);
    const tooBig = await gqlAs(admin, ACCOUNTS, { pageSize: 101 });
    expect(tooBig.code).toBe('VALIDATION_ERROR');
  });

  it('account: unknown id is NOT_FOUND, a malformed id a VALIDATION_ERROR; a view is audited', async () => {
    const admin = await signedInAs(app(), 'SUPPORT_ADMIN');
    const unknown = await gqlAs(admin, ACCOUNT_BY_ID, { id: new Types.ObjectId().toString() });
    expect(unknown.code).toBe('NOT_FOUND');
    expect((await gqlAs(admin, ACCOUNT_BY_ID, { id: '{"$ne":null}' })).code).toBe(
      'VALIDATION_ERROR',
    );
    const target = await makeUser({ roleKey: 'VIEWER' });
    const res = await gqlAs<{ account: AccountData }>(admin, ACCOUNT_BY_ID, { id: target.id });
    expect(res.data?.account).toMatchObject({ roleKey: 'VIEWER', totpEnrolled: true });
    expect(Object.keys(res.data?.account ?? {}).sort()).toEqual(ACCOUNT_KEYS);
    const [event] = await auditEvents({ action: 'users.view', outcome: 'SUCCESS' });
    expect(event).toMatchObject({ category: 'ACCOUNT', targetType: 'USER' });
    expect(String(event?.targetId)).toBe(target.id);
  });
});

describe('updateAccount', () => {
  it('changes name and email and records the changed field names', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    const target = await makeUser({ roleKey: 'SALES_MANAGER' });
    const res = await gqlAs<{ updateAccount: AccountData }>(admin, UPDATE, {
      id: target.id,
      input: {
        email: 'ABautista.Sales@crm.local',
        name: { given: 'Antonio', middle: 'Luna', family: 'Bautista', suffix: 'Jr.' },
      },
    });
    expect(res.data?.updateAccount).toMatchObject({
      email: 'abautista.sales@crm.local',
      name: { display: 'Antonio Luna Bautista Jr.' },
      roleKey: 'SALES_MANAGER',
    });
    const events = (await auditEvents({ action: 'users.update' })).filter(
      (e) => String(e.targetId) === target.id,
    );
    expect(events.map((e) => e.meta)).toEqual([{ changed: ['email', 'name'] }]);
    const unchanged = await gqlAs(admin, UPDATE, { id: target.id, input: {} });
    expect(unchanged.code).toBeNull();
  });

  it('an email already in use is EMAIL_TAKEN; the role cannot be changed', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    const other = await makeUser();
    const target = await makeUser({ roleKey: 'SUPPORT_AGENT' });
    const taken = await gqlAs(admin, UPDATE, { id: target.id, input: { email: other.email } });
    expect(taken.code).toBe('EMAIL_TAKEN');
    const role = await gqlAs(admin, UPDATE, { id: target.id, input: { roleKey: 'SUPER_ADMIN' } });
    expect(role.code).toBe('BAD_USER_INPUT');
    expect((await rawUser(target.id))?.roleKey).toBe('SUPPORT_AGENT');
  });
});
