import { describe, expect, it } from 'vitest';

import { makeUser } from '../../../test/factories/users.js';
import { newClient, useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs } from '../../../test/session.js';
import { ROLE_KEYS, type RoleKey, rolesPort } from '../../roles/index.js';
import {
  ACCOUNT_BY_ID,
  ACCOUNTS,
  accountInput,
  auditEvents,
  CREATE,
  REASON,
  RESET_TOTP,
  SET_STATUS,
  TEMP_PASSWORD,
  UNLOCK,
  UPDATE,
} from '../service/admin/tests/docs.js';

const { app } = useTestApp();
let serial = 0;
const freshEmail = () => `bagong.account${(serial += 1)}@crm.local`;

interface Field {
  name: string;
  key: string;
  doc: string;
  vars: (targetId: string, targetRoleKey: RoleKey) => Record<string, unknown>;
}

// Every root field of the users module with the key its @auth names in users.graphql.
const FIELDS: Field[] = [
  { name: 'accounts', key: 'users:read', doc: ACCOUNTS, vars: () => ({}) },
  { name: 'account', key: 'users:read', doc: ACCOUNT_BY_ID, vars: (id) => ({ id }) },
  {
    name: 'createAccount',
    key: 'users:manage',
    doc: CREATE,
    vars: (_id, roleKey) => ({ input: accountInput(freshEmail(), roleKey) }),
  },
  {
    name: 'updateAccount',
    key: 'users:manage',
    doc: UPDATE,
    vars: (id) => ({ id, input: { name: { given: 'Ma. Teresa', family: 'Navarro' } } }),
  },
  {
    name: 'setAccountStatus',
    key: 'users:manage',
    doc: SET_STATUS,
    vars: (id) => ({ id, status: 'DISABLED', reason: 'Umalis na sa kumpanya' }),
  },
  {
    name: 'issueTemporaryPassword',
    key: 'users:manage',
    doc: TEMP_PASSWORD,
    vars: (id) => ({ id }),
  },
  { name: 'unlockAccount', key: 'users:unlock', doc: UNLOCK, vars: (id) => ({ id }) },
  {
    name: 'resetAuthenticator',
    key: 'users:reset-totp',
    doc: RESET_TOTP,
    vars: (id) => ({ id, reason: REASON }),
  },
];
const READS = new Set(['accounts', 'account']);

/** The rule under test, from the role table: the field's key, and a Super Admin target needs a Super Admin. */
function allowed(callerRoleKey: RoleKey, field: Field, targetRoleKey: RoleKey): boolean {
  const held = new Set<string>(rolesPort.permissionsFor(callerRoleKey));
  if (!held.has(field.key)) return false;
  if (READS.has(field.name) || targetRoleKey !== 'SUPER_ADMIN') return true;
  return held.has('users:manage-super-admins');
}

// Role x field x target role, each a direct GraphQL call: the server refuses whatever the UI shows.
describe('permission matrix of the users root fields', () => {
  for (const roleKey of ROLE_KEYS) {
    for (const field of FIELDS) {
      it(`${roleKey} -> ${field.name}`, async () => {
        const caller = await signedInAs(app(), roleKey);
        for (const targetRoleKey of ROLE_KEYS) {
          const target = await makeUser({ roleKey: targetRoleKey });
          const res = await gqlAs(caller, field.doc, field.vars(target.id, targetRoleKey));
          const expected = allowed(roleKey, field, targetRoleKey) ? null : 'FORBIDDEN';
          expect(res.code, `${targetRoleKey}: ${JSON.stringify(res.errors)}`).toBe(expected);
        }
      });
    }
  }

  it('signed out: every field is UNAUTHENTICATED', async () => {
    const target = await makeUser({ roleKey: 'SALES_REP' });
    for (const field of FIELDS) {
      const res = await newClient(app()).gql(field.doc, field.vars(target.id, 'SALES_REP'));
      expect(res.code, field.name).toBe('UNAUTHENTICATED');
    }
  });
});

describe('Super Admin accounts need users:manage-super-admins', () => {
  it('REGULAR_ADMIN creating a SUPER_ADMIN is FORBIDDEN and audited as DENIED; SUPER_ADMIN can', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    const input = accountInput('lgonzales@crm.local', 'SUPER_ADMIN');
    expect((await gqlAs(admin, CREATE, { input })).code).toBe('FORBIDDEN');
    const denied = await auditEvents({ action: 'users.create', outcome: 'DENIED' });
    expect(denied.at(-1)).toMatchObject({
      category: 'ACCOUNT',
      actorRoleKey: 'REGULAR_ADMIN',
      meta: { targetRoleKey: 'SUPER_ADMIN' },
    });
    const superAdmin = await signedInAs(app(), 'SUPER_ADMIN');
    const created = await gqlAs(superAdmin, CREATE, { input });
    expect(created.code).toBeNull();
    expect(created.data).toMatchObject({
      createAccount: { account: { roleKey: 'SUPER_ADMIN', email: 'lgonzales@crm.local' } },
    });
  });

  it('REGULAR_ADMIN may create another Regular Admin and a Support Admin', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    for (const roleKey of ['REGULAR_ADMIN', 'SUPPORT_ADMIN']) {
      const res = await gqlAs(admin, CREATE, { input: accountInput(freshEmail(), roleKey) });
      expect(res.code, roleKey).toBeNull();
    }
  });

  it('SUPPORT_ADMIN calling createAccount is FORBIDDEN and audited as DENIED', async () => {
    const support = await signedInAs(app(), 'SUPPORT_ADMIN');
    const res = await gqlAs(support, CREATE, { input: accountInput('hindi.pwede@crm.local') });
    expect(res.code).toBe('FORBIDDEN');
    const denied = await auditEvents({ action: 'users.create', actorRoleKey: 'SUPPORT_ADMIN' });
    expect(denied.at(-1)).toMatchObject({ outcome: 'DENIED', category: 'ACCOUNT' });
  });

  it('a Regular Admin lists and opens Super Admin accounts (read-only)', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    const superAdmin = await makeUser({ roleKey: 'SUPER_ADMIN' });
    const list = await gqlAs<{ accounts: { items: { id: string }[] } }>(admin, ACCOUNTS, {
      filter: { roleKey: 'SUPER_ADMIN' },
      pageSize: 100,
    });
    expect(list.data?.accounts.items.map((a) => a.id)).toContain(superAdmin.id);
    const one = await gqlAs(admin, ACCOUNT_BY_ID, { id: superAdmin.id });
    expect(one.data).toMatchObject({ account: { id: superAdmin.id, roleLabel: 'Super Admin' } });
  });
});
