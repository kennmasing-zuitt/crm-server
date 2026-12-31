import { AppError, retryAfter } from '../../../../core/errors/AppError.js';
import { open, seal } from '../../../../shared/crypto/secretBox.js';
import { matchTotp, newTotpSecret, totpUri } from '../../../../shared/crypto/totp.js';
import { UserModel } from '../../db/user.model.js';
import type { TotpEnrolmentSecret } from '../../users.port.js';
import { LOCK_MS, MAX_FAILED_ATTEMPTS } from './credentials.js';

export const PENDING_TTL_MS = 15 * 60 * 1000;
const SECRETS =
  'email totp.enabledAt totp.lastStep totp.pendingAt totp.failedCount totp.lockedUntil ' +
  '+totp.secretEnc +totp.pendingSecretEnc';

const invalid = () => new AppError('INVALID_TOTP_CODE', 'That code is not valid.');

async function loadForTotp(userId: string) {
  const user = await UserModel.findById(userId).select(SECRETS).lean();
  if (!user) throw invalid();
  const lockedUntil = user.totp?.lockedUntil;
  const now = new Date();
  if (lockedUntil && lockedUntil > now) {
    throw new AppError('TOTP_LOCKED', 'Too many wrong codes. Try again later.', {
      retryAfterSeconds: retryAfter(lockedUntil, now),
    });
  }
  return user;
}

/** Counts a wrong code; the fifth in a row locks code entry for 15 minutes. */
async function fail(userId: string): Promise<never> {
  const after = await UserModel.findOneAndUpdate(
    { _id: userId },
    { $inc: { 'totp.failedCount': 1 } },
    { returnDocument: 'after' },
  )
    .select('totp.failedCount')
    .lean();
  if ((after?.totp?.failedCount ?? 0) >= MAX_FAILED_ATTEMPTS) {
    await UserModel.updateOne(
      { _id: userId },
      { $set: { 'totp.lockedUntil': new Date(Date.now() + LOCK_MS), 'totp.failedCount': 0 } },
    );
  }
  throw invalid();
}

export async function beginTotpEnrolment(userId: string): Promise<TotpEnrolmentSecret> {
  const secret = newTotpSecret();
  const user = await UserModel.findOneAndUpdate(
    { _id: userId, 'totp.enabledAt': null },
    { $set: { 'totp.pendingSecretEnc': seal(secret, userId), 'totp.pendingAt': new Date() } },
    { returnDocument: 'after' },
  )
    .select('email')
    .lean();
  if (!user) throw new AppError('WRONG_STAGE', 'An authenticator is already set up.');
  return { secret, otpauthUrl: totpUri(secret, user.email) };
}

export async function confirmTotpEnrolment(userId: string, code: string): Promise<void> {
  const user = await loadForTotp(userId);
  const pending = user.totp?.pendingSecretEnc;
  const pendingAt = user.totp?.pendingAt;
  if (!pending || !pendingAt || pendingAt.getTime() + PENDING_TTL_MS <= Date.now()) {
    throw new AppError('INVALID_TOTP_CODE', 'The QR code has expired. Start again.');
  }
  const step = await matchTotp(open(pending, userId), code);
  if (step === null) return fail(userId);
  const updated = await UserModel.updateOne(
    { _id: userId, 'totp.enabledAt': null, 'totp.pendingSecretEnc': pending },
    {
      $set: {
        'totp.secretEnc': pending,
        'totp.enabledAt': new Date(),
        'totp.lastStep': step,
        'totp.failedCount': 0,
      },
      $unset: { 'totp.pendingSecretEnc': 1, 'totp.pendingAt': 1, 'totp.lockedUntil': 1 },
    },
  );
  if (updated.modifiedCount === 0) throw invalid();
}

export async function consumeTotp(userId: string, code: string): Promise<void> {
  const user = await loadForTotp(userId);
  const sealed = user.totp?.secretEnc;
  if (!sealed || !user.totp?.enabledAt) throw invalid();
  const lastStep = user.totp.lastStep ?? null;
  const step = await matchTotp(open(sealed, userId), code, lastStep);
  if (step === null) return fail(userId);
  // Second replay layer, atomic: of two requests carrying the same code only one moves lastStep.
  const updated = await UserModel.updateOne(
    { _id: userId, $or: [{ 'totp.lastStep': { $lt: step } }, { 'totp.lastStep': null }] },
    { $set: { 'totp.lastStep': step, 'totp.failedCount': 0 }, $unset: { 'totp.lockedUntil': 1 } },
  );
  if (updated.modifiedCount === 0) throw invalid();
}
