import type { RequestContext } from '../../../../core/graphql/context.js';
import type { TemporaryPassword } from '../../../../generated/graphql.js';
import { hashPassword } from '../../../../shared/crypto/password.js';
import { newTempPassword, tempPasswordExpiry } from '../../../../shared/crypto/tempPassword.js';
import { UserModel } from '../../db/user.model.js';
import { assertCanManage, assertNotSelf } from './authorize.js';
import { loadStored } from './load.js';

/**
 * Replaces the password with a temporary one (five words, 72 h, changed at next sign-in), clears
 * a password lock and ends every session. The clear value is returned once and never stored.
 */
export async function issueTemporaryPassword(
  ctx: RequestContext,
  id: string,
): Promise<TemporaryPassword> {
  const target = await loadStored(id);
  await assertCanManage(ctx, 'users.temp-password', { id, roleKey: target.roleKey });
  assertNotSelf(ctx, id);
  const value = newTempPassword();
  const expiresAt = tempPasswordExpiry();
  const passwordHash = await hashPassword(value);
  await UserModel.updateOne(
    { _id: id },
    {
      $set: {
        passwordHash,
        passwordChangedAt: new Date(),
        mustChangePassword: true,
        tempPasswordExpiresAt: expiresAt,
        'login.failedCount': 0,
      },
      $unset: { 'login.lockedUntil': 1 },
      $inc: { sessionEpoch: 1 },
    },
  );
  return { value, expiresAt };
}
