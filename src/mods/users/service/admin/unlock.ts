import type { RequestContext } from '../../../../core/graphql/context.js';
import type { Account } from '../../../../generated/graphql.js';
import { UserModel } from '../../db/user.model.js';
import { assertCanAssist } from './authorize.js';
import { getAccount, loadStored } from './load.js';

/** Clears the password lock and the code lock (each set by five wrong attempts in a row). */
export async function unlockAccount(ctx: RequestContext, id: string): Promise<Account> {
  const target = await loadStored(id);
  await assertCanAssist(ctx, 'users.unlock', { id, roleKey: target.roleKey });
  await UserModel.updateOne(
    { _id: id },
    {
      $set: { 'login.failedCount': 0, 'totp.failedCount': 0 },
      $unset: { 'login.lockedUntil': 1, 'totp.lockedUntil': 1 },
    },
  );
  return getAccount(id);
}
