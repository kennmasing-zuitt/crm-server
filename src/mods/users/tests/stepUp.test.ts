import mongoose, { Types } from 'mongoose';
import { beforeEach, describe, expect, it } from 'vitest';

import { makeUser } from '../../../test/factories/users.js';
import { totpNow, useTestApp, wrongCode } from '../../../test/harness.js';
import { gqlAs, signedInAs } from '../../../test/session.js';
import { fakeContext } from '../../../test/contexts.js';
import { rolesPort } from '../../roles/index.js';
import { UserModel } from '../db/user.model.js';
import { setAccountStatus } from '../service/admin/setStatus.js';
import { accountInput, CHANGE_ROLE, CREATE, rawUser } from '../service/admin/tests/docs.js';

const { app } = useTestApp();
let serial = 0;
const freshEmail = () => `stepup${(serial += 1)}@crm.local`;
const disable = (id: string) => ({ id, status: 'DISABLED' as const, reason: 'Pagsubok' });
const asSuperAdmin = (id: string) =>
  fakeContext({
    session: { id: `s-${id}`, userId: id, stage: 'FULL' },
    principal: {
      id,
      email: `${id}@crm.local`,
      roleKey: 'SUPER_ADMIN',
      name: { given: 'Maria', family: 'Santos' },
      team: null,
      lastSignInAt: null,
    },
    permissions: new Set(rolesPort.permissionsFor('SUPER_ADMIN')),
    scopes: rolesPort.scopesFor('SUPER_ADMIN'),
  }).ctx;

describe('step-up TOTP for admin-kind accounts (graft 4)', () => {
  it('creating an admin needs a fresh code: none, wrong, right, then the same code again', async () => {
    const superAdmin = await signedInAs(app(), 'SUPER_ADMIN');
    const secret = superAdmin.user.totpSecret!;
    const create = (stepUpCode?: string) =>
      gqlAs(superAdmin, CREATE, { input: accountInput(freshEmail(), 'SUPPORT_ADMIN'), stepUpCode });
    expect((await create()).code).toBe('STEP_UP_REQUIRED');
    expect((await create(await wrongCode(secret))).code).toBe('INVALID_TOTP_CODE');
    const code = await totpNow(secret);
    expect((await create(code)).code).toBeNull();
    // The step is spent: the same code cannot authorise a second admin (replay protection).
    expect((await create(code)).code).toBe('INVALID_TOTP_CODE');
    expect(await UserModel.countDocuments({ roleKey: 'SUPPORT_ADMIN' })).toBe(1);
  });

  it('creating a user-kind account needs no code', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    const res = await gqlAs(admin, CREATE, { input: accountInput(freshEmail(), 'VIEWER') });
    expect(res.code).toBeNull();
  });

  it('promoting to and demoting from an admin role need a code; user-kind moves do not', async () => {
    const superAdmin = await signedInAs(app(), 'SUPER_ADMIN');
    const rep = await makeUser({ roleKey: 'SALES_REP', fields: { team: 'NCR' } });
    const promote = { id: rep.id, roleKey: 'REGULAR_ADMIN' };
    expect((await gqlAs(superAdmin, CHANGE_ROLE, promote)).code).toBe('STEP_UP_REQUIRED');
    expect((await rawUser(rep.id))?.roleKey).toBe('SALES_REP');
    const code = await totpNow(superAdmin.user.totpSecret!);
    const promoted = await gqlAs(superAdmin, CHANGE_ROLE, { ...promote, stepUpCode: code });
    expect(promoted.data).toMatchObject({
      changeAccountRole: { roleKey: 'REGULAR_ADMIN', team: null },
    });

    const viewer = await makeUser({ roleKey: 'VIEWER' });
    const moved = await gqlAs(superAdmin, CHANGE_ROLE, { id: viewer.id, roleKey: 'MARKETING' });
    expect(moved.code).toBeNull();
    const demote = { id: rep.id, roleKey: 'VIEWER' };
    expect((await gqlAs(superAdmin, CHANGE_ROLE, demote)).code).toBe('STEP_UP_REQUIRED');
  });

  it('a role change ends the sessions of the account and needs a team for sales roles', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    const agent = await signedInAs(app(), 'SUPPORT_AGENT');
    const toRep = { id: agent.user.id, roleKey: 'SALES_REP' };
    expect((await gqlAs(admin, CHANGE_ROLE, toRep)).code).toBe('VALIDATION_ERROR');
    const res = await gqlAs(admin, CHANGE_ROLE, { ...toRep, team: 'Cebu' });
    expect(res.data).toMatchObject({ changeAccountRole: { roleKey: 'SALES_REP', team: 'Cebu' } });
    expect((await gqlAs(agent, '{ me { id } }')).code).toBe('UNAUTHENTICATED');
    const back = await gqlAs(admin, CHANGE_ROLE, {
      id: agent.user.id,
      roleKey: 'VIEWER',
      team: 'X',
    });
    expect(back.code).toBe('VALIDATION_ERROR');
  });

  it('roleKey stays locked against every other update path', async () => {
    const user = await makeUser({ roleKey: 'VIEWER' });
    await expect(
      UserModel.updateOne({ _id: user.id }, { $set: { roleKey: 'SUPER_ADMIN' } }),
    ).rejects.toThrow(/immutable/);
    await expect(
      UserModel.findOneAndUpdate({ _id: user.id }, { roleKey: 'SUPER_ADMIN' }),
    ).rejects.toThrow(/immutable/);
    expect((await rawUser(user.id))?.roleKey).toBe('VIEWER');
  });
});

describe('the last active Super Admin', () => {
  // This file's database: retire the Super Admins earlier tests made, so each case starts with
  // exactly the accounts it creates.
  beforeEach(async () => {
    await UserModel.updateMany({ roleKey: 'SUPER_ADMIN' }, { $set: { status: 'DISABLED' } });
  });

  it('two Super Admins disabling each other at once: exactly one wins (no write skew)', async () => {
    // Service level, so both calls are surely past sign-in when they race.
    const a = await makeUser({ roleKey: 'SUPER_ADMIN' });
    const b = await makeUser({ roleKey: 'SUPER_ADMIN' });
    const results = await Promise.allSettled([
      setAccountStatus(asSuperAdmin(a.id), disable(b.id)),
      setAccountStatus(asSuperAdmin(b.id), disable(a.id)),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const refused = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(refused.reason).toMatchObject({ code: 'LAST_SUPER_ADMIN' });
    const active = await mongoose.connection
      .collection('users')
      .countDocuments({ roleKey: 'SUPER_ADMIN', status: 'ACTIVE' });
    expect(active).toBe(1);
  });

  it('demoting the other of two Super Admins works; the survivor is the last one', async () => {
    const a = await signedInAs(app(), 'SUPER_ADMIN');
    const b = await makeUser({ roleKey: 'SUPER_ADMIN' });
    const code = await totpNow(a.user.totpSecret!);
    const res = await gqlAs(a, CHANGE_ROLE, { id: b.id, roleKey: 'VIEWER', stepUpCode: code });
    expect(res.code).toBeNull();
    const left = await UserModel.find({ roleKey: 'SUPER_ADMIN', status: 'ACTIVE' }).lean();
    expect(left.map((u) => String(u._id))).toEqual([a.user.id]);
    expect(Types.ObjectId.isValid(a.user.id)).toBe(true);
  });
});
