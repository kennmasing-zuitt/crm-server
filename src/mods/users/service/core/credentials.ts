import { AppError, retryAfter } from '../../../../core/errors/AppError.js';
import {
  hashPassword,
  needsRehash,
  verifyAgainstDummy,
  verifyPassword,
} from '../../../../shared/crypto/password.js';
import { UserModel } from '../../db/user.model.js';
import type { AuthUser } from '../../users.port.js';
import { AUTH_FIELDS, toAuthUser } from './map.js';

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_MS = 15 * 60 * 1000;

// One code and one sentence for an unknown email and a wrong password.
const invalid = () => new AppError('INVALID_CREDENTIALS', 'Email or password is incorrect.');

/** Counts a wrong password; the fifth in a row locks the account for 15 minutes. */
async function registerFailure(id: unknown): Promise<void> {
  const after = await UserModel.findOneAndUpdate(
    { _id: id },
    { $inc: { 'login.failedCount': 1 } },
    { returnDocument: 'after' },
  )
    .select('login.failedCount')
    .lean();
  if ((after?.login?.failedCount ?? 0) >= MAX_FAILED_ATTEMPTS) {
    await UserModel.updateOne(
      { _id: id },
      { $set: { 'login.lockedUntil': new Date(Date.now() + LOCK_MS), 'login.failedCount': 0 } },
    );
  }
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
    await registerFailure(user._id);
    throw invalid();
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
