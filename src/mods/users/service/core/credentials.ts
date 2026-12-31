import { AppError, retryAfter } from '../../../../core/errors/AppError.js';
import {
  hashPassword,
  needsRehash,
  verifyAgainstDummy,
  verifyPassword,
} from '../../../../shared/crypto/password.js';
import { UserModel } from '../../db/user.model.js';
import type { AuthUser, LockoutPolicy } from '../../users.port.js';
import { AUTH_FIELDS, toAuthUser } from './map.js';
import { lockoutPolicy } from './policy.js';

// One code and one sentence for an unknown email and a wrong password.
const invalid = () => new AppError('INVALID_CREDENTIALS', 'Email or password is incorrect.');

/** Counts a wrong password; the policy's threshold in a row locks the account. */
async function registerFailure(id: unknown, policy: LockoutPolicy): Promise<boolean> {
  const after = await UserModel.findOneAndUpdate(
    { _id: id },
    { $inc: { 'login.failedCount': 1 } },
    { returnDocument: 'after' },
  )
    .select('login.failedCount')
    .lean();
  if ((after?.login?.failedCount ?? 0) >= policy.threshold) {
    const until = new Date(Date.now() + policy.lockMs);
    await UserModel.updateOne(
      { _id: id },
      { $set: { 'login.lockedUntil': until, 'login.failedCount': 0 } },
    );
    return true;
  }
  return false;
}

export async function verifyCredentials(email: string, password: string): Promise<AuthUser> {
  const user = await UserModel.findOne({ email: email.trim().toLowerCase() })
    .select(`${AUTH_FIELDS} +passwordHash tempPasswordExpiresAt`)
    .lean();
  if (!user) {
    await verifyAgainstDummy(password);
    throw invalid();
  }
  const now = new Date();
  const lockedUntil = user.login?.lockedUntil;
  if (lockedUntil && lockedUntil > now) {
    throw new AppError('ACCOUNT_LOCKED', 'Too many wrong passwords. Try again later.', {
      retryAfterSeconds: retryAfter(lockedUntil, now),
    });
  }
  if (!(await verifyPassword(user.passwordHash, password))) {
    const error = invalid();
    error.lockedNow = await registerFailure(user._id, await lockoutPolicy());
    throw error;
  }
  // Only a caller who knows the password learns these two states.
  if (user.status !== 'ACTIVE') {
    throw new AppError('ACCOUNT_DISABLED', 'This account is disabled.');
  }
  if (user.mustChangePassword && user.tempPasswordExpiresAt && user.tempPasswordExpiresAt <= now) {
    throw new AppError('TEMP_PASSWORD_EXPIRED', 'This temporary password has expired.');
  }
  const set: Record<string, unknown> = { 'login.failedCount': 0 };
  if (needsRehash(user.passwordHash)) set.passwordHash = await hashPassword(password);
  await UserModel.updateOne({ _id: user._id }, { $set: set, $unset: { 'login.lockedUntil': 1 } });
  return toAuthUser(user);
}

export async function checkPassword(userId: string, password: string): Promise<boolean> {
  const user = await UserModel.findById(userId).select('+passwordHash').lean();
  if (!user) return verifyAgainstDummy(password);
  return verifyPassword(user.passwordHash, password);
}

export async function setPassword(userId: string, newPassword: string): Promise<AuthUser> {
  const user = await UserModel.findOneAndUpdate(
    { _id: userId },
    {
      $set: {
        passwordHash: await hashPassword(newPassword),
        passwordChangedAt: new Date(),
        mustChangePassword: false,
        'login.failedCount': 0,
      },
      $unset: { tempPasswordExpiresAt: 1, 'login.lockedUntil': 1 },
      $inc: { sessionEpoch: 1 },
    },
    { returnDocument: 'after' },
  )
    .select(AUTH_FIELDS)
    .lean();
  if (!user) throw new AppError('NOT_FOUND', 'Account not found.');
  return toAuthUser(user);
}
