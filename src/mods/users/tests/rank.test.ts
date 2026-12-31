import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import { makeUser } from '../../../test/factories/users.js';
import { newClient, totpNow, useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs } from '../../../test/session.js';
import { ROLE_KEYS, type RoleKey, rolesPort } from '../../roles/index.js';
import {
  ACCOUNT_BY_ID,
  ACCOUNTS,
  accountInput,
  auditEvents,
  CHANGE_ROLE,
  CREATE,
  REASON,
  RESET_TOTP,
  SET_STATUS,
  TEMP_PASSWORD,
  UNLOCK,
  UPDATE,
} from '../service/admin/tests/docs.js';

const { app } = useTestApp();
const oid = (id: string) => new Types.ObjectId(id);
let serial = 0;
const freshEmail = () => `bagong.account${(serial += 1)}@crm.local`;

// The rank rule as the spec states it (graft 3, DECISIONS row 13), written out independently of
// rolesPort.canManage: SA 3, RA 2, SP 1, every user-kind role 0; act only on a strictly lower
// rank, except a Super Admin on another Super Admin.
const RANK: Record<RoleKey, number> = {
  SUPER_ADMIN: 3,
  REGULAR_ADMIN: 2,
  SUPPORT_ADMIN: 1,
  SALES_MANAGER: 0,
  SALES_REP: 0,
  MARKETING: 0,
  SUPPORT_AGENT: 0,
  VIEWER: 0,
};
const outranks = (actor: RoleKey, target: RoleKey) =>
  RANK[actor] > RANK[target] || (actor === 'SUPER_ADMIN' && target === 'SUPER_ADMIN');

interface Field {
  name: string;
  key: string;
  doc: string;
  /** The role the call gives an account, beyond the target's current role (create, change). */
  newRole?: (target: RoleKey) => RoleKey;
  vars: (id: string, target: RoleKey, stepUpCode: string) => Record<string, unknown>;
}

const demoteTo = (target: RoleKey): RoleKey => (target === 'VIEWER' ? 'MARKETING' : 'VIEWER');
const FIELDS: Field[] = [
  {
    name: 'createAccount',
    key: 'users:manage',
    doc: CREATE,
    newRole: (target) => target,
    vars: (_id, target, stepUpCode) => ({ input: accountInput(freshEmail(), target), stepUpCode }),
  },
  {
    name: 'updateAccount',
    key: 'users:manage',
    doc: UPDATE,
    vars: (id) => ({ id, input: { name: { given: 'Ma. Teresa', family: 'Navarro' } } }),
  },
  {
    name: 'changeAccountRole',
    key: 'users:manage',
    doc: CHANGE_ROLE,
    newRole: demoteTo,
    vars: (id, target, stepUpCode) => ({ id, roleKey: demoteTo(target), stepUpCode }),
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
    name: 'resetTotp',
    key: 'users:reset-totp',
    doc: RESET_TOTP,
    vars: (id, _target, stepUpCode) => ({ id, reason: REASON, stepUpCode }),
  },
];

function expected(caller: RoleKey, field: Field, target: RoleKey): string | null {
  if (!rolesPort.holds(caller, field.key)) return 'FORBIDDEN';
  if (!outranks(caller, target)) return 'FORBIDDEN';
  if (field.newRole && !outranks(caller, field.newRole(target))) return 'FORBIDDEN';
  return null;
}

// Role x field x target role, each a direct GraphQL call by a fresh caller (one step-up code
// each, so no code is ever reused): the server refuses whatever the UI shows or hides.
describe('rank matrix of the account mutations', () => {
  for (const roleKey of ROLE_KEYS) {
    for (const field of FIELDS) {
      it(`${roleKey} -> ${field.name}`, async () => {
        for (const target of ROLE_KEYS) {
          const caller = await signedInAs(app(), roleKey);
          const subject = await makeUser({ roleKey: target });
          const code = await totpNow(caller.user.totpSecret!);
          const res = await gqlAs(caller, field.doc, field.vars(subject.id, target, code));
          expect(res.code, `${target}: ${res.errors[0]?.message ?? ''}`).toBe(
            expected(roleKey, field, target),
          );
        }
      });
    }
  }

  it('reads (accounts, account) need users:read only, whatever the target role', async () => {
    for (const roleKey of ROLE_KEYS) {
      const caller = await signedInAs(app(), roleKey);
      const superAdmin = await makeUser({ roleKey: 'SUPER_ADMIN' });
      const want = rolesPort.holds(roleKey, 'users:read') ? null : 'FORBIDDEN';
      expect((await gqlAs(caller, ACCOUNTS)).code, roleKey).toBe(want);
      expect((await gqlAs(caller, ACCOUNT_BY_ID, { id: superAdmin.id })).code, roleKey).toBe(want);
    }
  });

  it('signed out: every field is UNAUTHENTICATED', async () => {
    const target = await makeUser({ roleKey: 'SALES_REP' });
    for (const field of FIELDS) {
      const res = await newClient(app()).gql(field.doc, field.vars(target.id, 'SALES_REP', ''));
      expect(res.code, field.name).toBe('UNAUTHENTICATED');
    }
  });
});

describe('rank refusals are audited DENIED with reason RANK', () => {
  it('Regular Admin on a Super Admin and on another Regular Admin', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    for (const target of ['SUPER_ADMIN', 'REGULAR_ADMIN'] as const) {
      const subject = await makeUser({ roleKey: target });
      const res = await gqlAs(admin, UPDATE, { id: subject.id, input: { name: null } });
      expect(res.code, target).toBe('FORBIDDEN');
      const [event] = await auditEvents({ reason: 'RANK', targetId: oid(subject.id) });
      expect(event, target).toMatchObject({
        category: 'SECURITY',
        outcome: 'DENIED',
        actorRoleKey: 'REGULAR_ADMIN',
        targetType: 'USER',
      });
    }
  });

  it('Support Admin resetting a Regular Admin; nothing changes on the target', async () => {
    const support = await signedInAs(app(), 'SUPPORT_ADMIN');
    const regular = await makeUser({ roleKey: 'REGULAR_ADMIN' });
    const code = await totpNow(support.user.totpSecret!);
    const res = await gqlAs(support, RESET_TOTP, {
      id: regular.id,
      reason: REASON,
      stepUpCode: code,
    });
    expect(res.code).toBe('FORBIDDEN');
    expect(await auditEvents({ reason: 'RANK', targetId: oid(regular.id) })).toHaveLength(1);
    const after = await gqlAs<{ account: { totpEnrolled: boolean } }>(
      await signedInAs(app(), 'SUPER_ADMIN'),
      ACCOUNT_BY_ID,
      { id: regular.id },
    );
    expect(after.data?.account.totpEnrolled).toBe(true);
  });

  it('acting on oneself is CANNOT_MODIFY_SELF for every account mutation', async () => {
    const superAdmin = await signedInAs(app(), 'SUPER_ADMIN');
    for (const field of FIELDS.filter(
      (f) => f.name !== 'createAccount' && f.name !== 'unlockAccount',
    )) {
      const code = await totpNow(superAdmin.user.totpSecret!);
      const res = await gqlAs(
        superAdmin,
        field.doc,
        field.vars(superAdmin.user.id, 'SUPER_ADMIN', code),
      );
      expect(res.code, field.name).toBe('CANNOT_MODIFY_SELF');
    }
  });
});
