import type { RequestContext } from '../../../../core/graphql/context.js';
import type { Account } from '../../../../generated/graphql.js';
import { UserModel } from '../../db/user.model.js';
import type { ResetTotpInput } from '../../dto/users.zod.js';
import { assertCanManage, assertNotSelf, stepUpFor } from './authorize.js';
import { getAccount, loadStored } from './load.js';

const TOTP_STATE = ['secretEnc', 'pendingSecretEnc', 'pendingAt', 'enabledAt', 'lastStep'];

/**
 * Removes the authenticator (for a lost phone), clears the code lock and ends every session. The
 * account's next sign-in stops at the QR step. An admin-kind target needs the caller's step-up.
 */
export async function resetTotp(ctx: RequestContext, input: ResetTotpInput): Promise<Account> {
  const { id, reason } = input;
  const target = await loadStored(id);
  assertNotSelf(ctx, id);
  await assertCanManage(ctx, { id, roleKey: target.roleKey });
  await stepUpFor(ctx, [target.roleKey], input.stepUpCode);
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
    meta: { reasonLength: reason.length },
  });
  return getAccount(id);
}
