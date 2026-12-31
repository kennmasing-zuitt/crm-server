import type { RequestContext } from '../../../../core/graphql/context.js';
import type { Account } from '../../../../generated/graphql.js';
import { UserModel } from '../../db/user.model.js';
import type { ResetAuthenticatorInput } from '../../dto/users.zod.js';
import { assertCanAssist, assertNotSelf } from './authorize.js';
import { getAccount, loadStored } from './load.js';

const TOTP_STATE = ['secretEnc', 'pendingSecretEnc', 'pendingAt', 'enabledAt', 'lastStep'];

/**
 * Removes the authenticator (for a lost phone), clears the code lock and ends every session. The
 * account's next sign-in stops at the QR step.
 */
export async function resetAuthenticator(
  ctx: RequestContext,
  input: ResetAuthenticatorInput,
): Promise<Account> {
  const { id, reason } = input;
  const target = await loadStored(id);
  assertNotSelf(ctx, id);
  await assertCanAssist(ctx, 'users.reset-totp', { id, roleKey: target.roleKey });
  await UserModel.updateOne(
    { _id: id },
    {
      $unset: Object.fromEntries(
        [...TOTP_STATE, 'lockedUntil'].map((field) => [`totp.${field}`, 1]),
      ),
      $set: { 'totp.failedCount': 0 },
      $inc: { sessionEpoch: 1 },
    },
  );
  await ctx.audit({
    action: 'users.reset-totp',
    outcome: 'SUCCESS',
    targetId: id,
    meta: { reason },
  });
  return getAccount(id);
}
