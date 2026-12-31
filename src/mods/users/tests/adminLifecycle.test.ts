import { Types } from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeUser, TEST_PASSWORD } from '../../../test/factories/users.js';
import { newClient, totpNow, useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs } from '../../../test/session.js';
import { UserModel } from '../db/user.model.js';
import {
  type AccountData,
  auditEvents,
  ME,
  rawUser,
  REASON,
  RESET_TOTP,
  SET_NEW_PASSWORD,
  SET_STATUS,
  SIGN_IN,
  TEMP_PASSWORD,
  type TempPasswordData,
  UNLOCK,
} from '../service/admin/tests/docs.js';

const { app } = useTestApp();
afterEach(() => {
  vi.useRealTimers();
});
const HOUR = 3600 * 1000;
const oid = (id: string) => new Types.ObjectId(id);
const signIn = (email: string, password: string) =>
  newClient(app()).gql<{ signIn: { stage: string } }>(SIGN_IN, { email, password });
const disable = (id: string) => ({ id, status: 'DISABLED', reason: 'Umalis na sa kumpanya' });

describe('setAccountStatus', () => {
  it('disabling ends the sessions and blocks sign-in; enabling restores it', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    const rep = await signedInAs(app(), 'SALES_REP');
    const res = await gqlAs<{ setAccountStatus: AccountData }>(
      admin,
      SET_STATUS,
      disable(rep.user.id),
    );
    expect(res.data?.setAccountStatus.status).toBe('DISABLED');
    expect((await gqlAs(rep, ME)).code).toBe('UNAUTHENTICATED');
    expect((await signIn(rep.user.email, TEST_PASSWORD)).code).toBe('ACCOUNT_DISABLED');
    const enabled = await gqlAs(admin, SET_STATUS, {
      id: rep.user.id,
      status: 'ACTIVE',
      reason: 'Bumalik sa kumpanya',
    });
    expect(enabled.code).toBeNull();
    expect((await signIn(rep.user.email, TEST_PASSWORD)).data?.signIn.stage).toBe('TOTP_CHALLENGE');
    // The reason is free text: only its length is stored (audit meta never holds free text).
    const events = await auditEvents({ action: 'users.set-status', targetId: oid(rep.user.id) });
    expect(events.map((e) => e.meta)).toEqual([
      { status: 'DISABLED', reasonLength: 'Umalis na sa kumpanya'.length },
      { status: 'ACTIVE', reasonLength: 'Bumalik sa kumpanya'.length },
    ]);
  });

  it('a blank or over-long reason is a VALIDATION_ERROR', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    const target = await makeUser();
    for (const reason of ['   ', 'x'.repeat(201)]) {
      const res = await gqlAs(admin, SET_STATUS, { ...disable(target.id), reason });
      expect(res.code).toBe('VALIDATION_ERROR');
    }
    expect(
      (await gqlAs(admin, SET_STATUS, { ...disable(target.id), reason: 'x'.repeat(200) })).code,
    ).toBeNull();
  });

  it('own account is CANNOT_MODIFY_SELF; another Super Admin may be disabled', async () => {
    const only = await signedInAs(app(), 'SUPER_ADMIN');
    const retired = await makeUser({ roleKey: 'SUPER_ADMIN', fields: { status: 'DISABLED' } });
    expect((await gqlAs(only, SET_STATUS, disable(only.user.id))).code).toBe('CANNOT_MODIFY_SELF');
    expect((await rawUser(only.user.id))?.status).toBe('ACTIVE');
    const second = await signedInAs(app(), 'SUPER_ADMIN');
    expect((await gqlAs(only, SET_STATUS, disable(second.user.id))).code).toBeNull();
    expect((await gqlAs(only, SET_STATUS, disable(retired.id))).code).toBeNull();
    expect(await UserModel.countDocuments({ roleKey: 'SUPER_ADMIN', status: 'ACTIVE' })).toBe(1);
  });
});

describe('issueTemporaryPassword', () => {
  it('works once: after the new password is set the temporary one is refused', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    const rep = await signedInAs(app(), 'SALES_REP');
    const issued = await gqlAs<{ issueTemporaryPassword: TempPasswordData }>(admin, TEMP_PASSWORD, {
      id: rep.user.id,
    });
    const temp = issued.data!.issueTemporaryPassword.value;
    expect(temp).toMatch(/^[a-z]+(-[a-z]+){4}$/);
    expect((await gqlAs(rep, ME)).code).toBe('UNAUTHENTICATED');
    expect((await signIn(rep.user.email, TEST_PASSWORD)).code).toBe('INVALID_CREDENTIALS');

    const client = newClient(app());
    const first = await client.gql(SIGN_IN, { email: rep.user.email, password: temp });
    expect(first.data).toEqual({ signIn: { stage: 'PASSWORD_CHANGE' } });
    const changed = await client.gql(SET_NEW_PASSWORD, { p: 'apat na kalabaw sa bukid 2027' });
    expect(changed.data).toEqual({ setNewPassword: { stage: 'TOTP_CHALLENGE' } });
    expect((await signIn(rep.user.email, temp)).code).toBe('INVALID_CREDENTIALS');
  });

  it('expires after 72 hours', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    const rep = await makeUser();
    const issued = await gqlAs<{ issueTemporaryPassword: TempPasswordData }>(admin, TEMP_PASSWORD, {
      id: rep.id,
    });
    const { value, expiresAt } = issued.data!.issueTemporaryPassword;
    const start = Date.now();
    expect(Date.parse(expiresAt) - start).toBeLessThanOrEqual(72 * HOUR);
    vi.useFakeTimers({ toFake: ['Date'], now: start + 72 * HOUR - 60 * 1000 });
    expect((await signIn(rep.email, value)).data?.signIn.stage).toBe('PASSWORD_CHANGE');
    vi.setSystemTime(start + 72 * HOUR + 1000);
    expect((await signIn(rep.email, value)).code).toBe('TEMP_PASSWORD_EXPIRED');
  });

  it('for the own account is CANNOT_MODIFY_SELF', async () => {
    const admin = await signedInAs(app(), 'SUPER_ADMIN');
    expect((await gqlAs(admin, TEMP_PASSWORD, { id: admin.user.id })).code).toBe(
      'CANNOT_MODIFY_SELF',
    );
  });
});

describe('unlockAccount', () => {
  it('clears the password lock and the code lock', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    const until = new Date(Date.now() + 10 * 60 * 1000);
    const locked = await makeUser({
      fields: {
        login: { failedCount: 0, lockedUntil: until },
        totp: { failedCount: 3, lockedUntil: new Date(until.getTime() + 60000) },
      },
    });
    expect((await signIn(locked.email, TEST_PASSWORD)).code).toBe('ACCOUNT_LOCKED');
    const res = await gqlAs<{ unlockAccount: AccountData }>(admin, UNLOCK, { id: locked.id });
    expect(res.data?.unlockAccount.lockedUntil).toBeNull();
    const stored = await rawUser(locked.id);
    expect(stored?.login).toEqual({ failedCount: 0 });
    expect(stored?.totp.lockedUntil).toBeUndefined();
    expect(stored?.totp.failedCount).toBe(0);
    expect((await signIn(locked.email, TEST_PASSWORD)).code).toBeNull();
  });
});

describe('resetTotp', () => {
  it('SUPPORT_ADMIN resets a Sales Rep: sessions die and the next sign-in is TOTP_ENROLMENT', async () => {
    const support = await signedInAs(app(), 'SUPPORT_ADMIN');
    const rep = await signedInAs(app(), 'SALES_REP');
    const res = await gqlAs<{ resetTotp: AccountData }>(support, RESET_TOTP, {
      id: rep.user.id,
      reason: REASON,
    });
    expect(res.data?.resetTotp).toMatchObject({ totpEnrolled: false, status: 'ACTIVE' });
    expect((await gqlAs(rep, ME)).code).toBe('UNAUTHENTICATED');
    expect((await rawUser(rep.user.id))?.totp).toEqual({ failedCount: 0 });
    const again = await signIn(rep.user.email, TEST_PASSWORD);
    expect(again.data).toEqual({ signIn: { stage: 'TOTP_ENROLMENT' } });
    const events = await auditEvents({ action: 'users.reset-totp', targetId: oid(rep.user.id) });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      category: 'ACCOUNT',
      actorRoleKey: 'SUPPORT_ADMIN',
      meta: { reasonLength: REASON.length },
    });
  });

  it('SUPPORT_ADMIN resetting a Super Admin is FORBIDDEN; on self it is CANNOT_MODIFY_SELF', async () => {
    const support = await signedInAs(app(), 'SUPPORT_ADMIN');
    const superAdmin = await signedInAs(app(), 'SUPER_ADMIN');
    const reset = (who: typeof support, id: string, stepUpCode?: string) =>
      gqlAs(who, RESET_TOTP, { id, reason: REASON, stepUpCode }).then((res) => res.code);
    expect(await reset(support, superAdmin.user.id)).toBe('FORBIDDEN');
    expect((await rawUser(superAdmin.user.id))?.totp.enabledAt).toBeInstanceOf(Date);
    expect(await reset(support, support.user.id)).toBe('CANNOT_MODIFY_SELF');
    expect(await reset(superAdmin, superAdmin.user.id)).toBe('CANNOT_MODIFY_SELF');
    // An admin-kind target needs the caller's step-up code (graft 4).
    expect(await reset(superAdmin, support.user.id)).toBe('STEP_UP_REQUIRED');
    const code = await totpNow(superAdmin.user.totpSecret!);
    expect(await reset(superAdmin, support.user.id, code)).toBeNull();
  });
});
