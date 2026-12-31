import { describe, expect, it } from 'vitest';

import { TEST_PASSWORD } from '../../../test/factories/users.js';
import { useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs } from '../../../test/session.js';
import {
  accountInput,
  auditEvents,
  CHANGE_ROLE,
  CREATE,
  type CreateData,
  REASON,
  RESET_TOTP,
  SET_STATUS,
  TEMP_PASSWORD,
  type TempPasswordData,
  UNLOCK,
  UPDATE,
} from '../service/admin/tests/docs.js';

const { app } = useTestApp();

describe('audit', () => {
  it('every admin action writes exactly one ACCOUNT row for its target, with its meta', async () => {
    const admin = await signedInAs(app(), 'SUPER_ADMIN');
    const created = await gqlAs<CreateData>(admin, CREATE, {
      input: accountInput('audit.rep@crm.local'),
    });
    const id = created.data!.createAccount.account.id;
    const rows = async () => (await auditEvents()).filter((e) => String(e.targetId) === id);
    let seen = 0;
    /** The rows the last call added for the target: exactly one, of this action. */
    const added = async (action: string) => {
      const all = await rows();
      const fresh = all.slice(seen);
      seen = all.length;
      expect(
        fresh.map((e) => e.action),
        action,
      ).toEqual([`users.${action}`]);
      expect(fresh[0], action).toMatchObject({
        category: 'ACCOUNT',
        outcome: 'SUCCESS',
        targetType: 'USER',
      });
      expect(String(fresh[0]!.actorId), action).toBe(admin.user.id);
      return fresh[0]!.meta as Record<string, unknown> | undefined;
    };
    const status = (value: string, reason: string) =>
      gqlAs(admin, SET_STATUS, { id, status: value, reason });

    expect(await added('create')).toBeUndefined();
    await gqlAs(admin, UPDATE, { id, input: { name: { given: 'Carmela', family: 'Cruz' } } });
    expect(await added('update')).toEqual({ changed: ['name'] });
    await status('DISABLED', 'Umalis na sa kumpanya');
    expect(await added('set-status')).toEqual({ status: 'DISABLED', reasonLength: 21 });
    await status('ACTIVE', 'Bumalik');
    expect(await added('set-status')).toEqual({ status: 'ACTIVE', reasonLength: 7 });
    const issued = await gqlAs<{ issueTemporaryPassword: TempPasswordData }>(admin, TEMP_PASSWORD, {
      id,
    });
    await added('temp-password');
    await gqlAs(admin, UNLOCK, { id });
    await added('unlock');
    await gqlAs(admin, RESET_TOTP, { id, reason: REASON });
    expect(await added('reset-totp')).toEqual({ reasonLength: REASON.length });
    await gqlAs(admin, CHANGE_ROLE, { id, roleKey: 'MARKETING' });
    expect(await added('change-role')).toEqual({ from: 'SALES_REP', to: 'MARKETING' });

    // No event stores a password in any meta field, and meta never holds a hash or a secret.
    const firstTemp = created.data!.createAccount.temporaryPassword.value;
    const secrets = [firstTemp, issued.data!.issueTemporaryPassword.value, TEST_PASSWORD];
    for (const event of await auditEvents()) {
      const meta = (event.meta ?? {}) as Record<string, unknown>;
      for (const secret of secrets) expect(Object.values(meta).map(String)).not.toContain(secret);
      for (const key of ['passwordHash', 'secretEnc', 'password', 'value']) {
        expect(meta).not.toHaveProperty(key);
      }
    }
  });

  it('a call that changes nothing still leaves one row (written by the guard)', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    const rep = await signedInAs(app(), 'SALES_REP');
    const id = rep.user.id;
    const res = await gqlAs(admin, SET_STATUS, {
      id,
      status: 'ACTIVE',
      reason: 'Walang pagbabago',
    });
    expect(res.code).toBeNull();
    const mine = (await auditEvents({ action: 'users.set-status' })).filter(
      (e) => String(e.targetId) === id,
    );
    expect(mine).toHaveLength(1);
    expect(mine[0]?.meta).toBeUndefined();
  });
});
