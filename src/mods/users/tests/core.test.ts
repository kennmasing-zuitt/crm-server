import mongoose, { Types } from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeUser, TEST_PASSWORD } from '../../../test/factories/users.js';
import { totpNow, useTestDb } from '../../../test/harness.js';
import { UserModel } from '../db/user.model.js';
import { usersPort } from '../index.js';
import { createUserWithTempPassword } from '../service/core/create.js';

useTestDb();
afterEach(() => {
  vi.useRealTimers();
});
const raw = (id: string) =>
  mongoose.connection.collection('users').findOne({ _id: new Types.ObjectId(id) });
const codeOf = (promise: Promise<unknown>) =>
  promise.then(
    () => 'OK',
    (error: { code?: string }) => error.code ?? String(error),
  );

describe('user model', () => {
  it('never returns the password hash or TOTP secrets unless asked by name', async () => {
    const user = await makeUser();
    await usersPort.beginTotpEnrolment((await makeUser({ enrolled: false })).id);
    for (const doc of [
      await UserModel.findById(user.id).lean(),
      await UserModel.findById(user.id).select('email totp').lean(),
      await UserModel.find({ _id: user.id }).select({ totp: 1 }).lean(),
      await UserModel.findOneAndUpdate({ _id: user.id }, { $set: { 'login.failedCount': 0 } })
        .select('totp')
        .lean(),
      await UserModel.findOne({ 'totp.pendingAt': { $exists: true } }).lean(),
    ].flat()) {
      const row = doc as { totp?: object } | null;
      expect(row).not.toHaveProperty('passwordHash');
      expect(row?.totp ?? {}).not.toHaveProperty('secretEnc');
      expect(row?.totp ?? {}).not.toHaveProperty('pendingSecretEnc');
    }
    const narrowed = await UserModel.findById(user.id).select('email totp').lean();
    expect(narrowed?.totp?.enabledAt).toBeInstanceOf(Date);
    const asked = await UserModel.findById(user.id).select('+totp.secretEnc').lean();
    expect(asked?.totp?.secretEnc).toMatch(/^k1\./);
    const authUser = await usersPort.getAuthUser(user.id);
    expect(Object.keys(authUser ?? {}).sort()).toEqual(
      [
        'email',
        'id',
        'lastSignInAt',
        'mustChangePassword',
        'name',
        'roleKey',
        'sessionEpoch',
        'status',
        'team',
        'totpEnrolled',
      ].sort(),
    );
  });

  it('email is unique and stored lowercase', async () => {
    const user = await makeUser();
    const again = createUserWithTempPassword({
      email: user.email.toUpperCase(),
      name: { given: 'Carmela', family: 'Villanueva' },
      roleKey: 'SALES_REP',
    });
    await expect(again).rejects.toMatchObject({ code: 11000 });
  });

  it('the role is fixed at creation and unknown fields are an error', async () => {
    const user = await makeUser({ roleKey: 'REGULAR_ADMIN' });
    const doc = await UserModel.findById(user.id);
    doc!.set('roleKey', 'SUPER_ADMIN');
    await expect(doc!.save()).rejects.toThrow(/immutable/);
    await expect(
      UserModel.updateOne({ _id: user.id }, { $set: { roleKey: 'SUPER_ADMIN' } }),
    ).rejects.toThrow(/immutable/);
    expect((await raw(user.id))?.roleKey).toBe('REGULAR_ADMIN');
    await expect(
      UserModel.updateOne({ _id: user.id }, { $set: { isSuperuser: true } }),
    ).rejects.toThrow(/isSuperuser/);
  });
});

describe('users port', () => {
  it('a new account gets a hashed five-word temporary password valid 72 hours', async () => {
    const created = await createUserWithTempPassword({
      email: 'cvillanueva@crm.local',
      name: { given: 'Carmela', family: 'Villanueva' },
      roleKey: 'MARKETING',
    });
    const stored = await raw(created.id);
    expect(stored).toMatchObject({ mustChangePassword: true, status: 'ACTIVE', sessionEpoch: 0 });
    expect(stored?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(Object.values(stored ?? {}).map(String)).not.toContain(created.temporaryPassword.value);
    const user = await usersPort.verifyCredentials(
      'cvillanueva@crm.local',
      created.temporaryPassword.value,
    );
    expect(user).toMatchObject({
      mustChangePassword: true,
      totpEnrolled: false,
      roleKey: 'MARKETING',
    });

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 72 * 3600 * 1000 + 1000 });
    const late = usersPort.verifyCredentials(
      'cvillanueva@crm.local',
      created.temporaryPassword.value,
    );
    expect(await codeOf(late)).toBe('TEMP_PASSWORD_EXPIRED');
  });

  it('setPassword clears the temporary flag and ends every session (epoch + 1)', async () => {
    const user = await makeUser({
      fields: { mustChangePassword: true, tempPasswordExpiresAt: new Date() },
    });
    const updated = await usersPort.setPassword(user.id, 'bagong password na mahaba');
    expect(updated).toMatchObject({ mustChangePassword: false, sessionEpoch: 1 });
    expect((await raw(user.id))?.tempPasswordExpiresAt).toBeUndefined();
    expect(await usersPort.checkPassword(user.id, 'bagong password na mahaba')).toBe(true);
    expect(await usersPort.checkPassword(user.id, TEST_PASSWORD)).toBe(false);
  });

  it('a pending enrolment expires after 15 minutes', async () => {
    const user = await makeUser({ enrolled: false });
    const { secret } = await usersPort.beginTotpEnrolment(user.id);
    expect((await raw(user.id))?.totp.pendingSecretEnc).toMatch(/^k1\./);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 15 * 60 * 1000 + 1000 });
    expect(await codeOf(usersPort.confirmTotpEnrolment(user.id, await totpNow(secret)))).toBe(
      'INVALID_TOTP_CODE',
    );
    const again = await usersPort.beginTotpEnrolment(user.id);
    expect(again.secret).not.toBe(secret);
    expect(await codeOf(usersPort.confirmTotpEnrolment(user.id, await totpNow(again.secret)))).toBe(
      'OK',
    );
    expect(await codeOf(usersPort.beginTotpEnrolment(user.id))).toBe('WRONG_STAGE');
  });

  it('consumeTotp: a sealed secret moved to another account does not open (no code works)', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const sealedOfA = (await raw(a.id))?.totp.secretEnc;
    await mongoose.connection
      .collection('users')
      .updateOne({ _id: new Types.ObjectId(b.id) }, { $set: { 'totp.secretEnc': sealedOfA } });
    await expect(usersPort.consumeTotp(b.id, await totpNow(a.totpSecret!))).rejects.toThrow();
    expect(await codeOf(usersPort.consumeTotp(a.id, await totpNow(a.totpSecret!)))).toBe('OK');
  });

  it('consumeTotp refuses an account with no authenticator', async () => {
    const user = await makeUser({ enrolled: false });
    expect(await codeOf(usersPort.consumeTotp(user.id, '123456'))).toBe('INVALID_TOTP_CODE');
    expect(await codeOf(usersPort.consumeTotp(new Types.ObjectId().toString(), '123456'))).toBe(
      'INVALID_TOTP_CODE',
    );
  });
});
