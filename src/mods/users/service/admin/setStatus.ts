import { withTransaction } from '../../../../core/db/transaction.js';
import type { RequestContext } from '../../../../core/graphql/context.js';
import type { Account } from '../../../../generated/graphql.js';
import { UserModel } from '../../db/user.model.js';
import type { SetAccountStatusInput } from '../../dto/users.zod.js';
import {
  assertCanManage,
  assertNotSelf,
  isLastSuperAdmin,
  lastGuardedRoles,
  lastSuperAdmin,
} from './authorize.js';
import { getAccount, loadStored } from './load.js';

/** Disables or enables an account. Disabling ends every session of the account at once. */
export async function setAccountStatus(
  ctx: RequestContext,
  input: SetAccountStatusInput,
): Promise<Account> {
  const { id, status, reason } = input;
  const target = await loadStored(id);
  assertNotSelf(ctx, id);
  await assertCanManage(ctx, { id, roleKey: target.roleKey });
  if (target.status === status) return getAccount(id);

  const disabling = status === 'DISABLED';
  const guardsLast = disabling && (await isLastSuperAdmin(id, target.roleKey));
  if (guardsLast) throw lastSuperAdmin();
  const guarded = disabling && lastGuardedRoles().some((role) => role === target.roleKey);

  await withTransaction(async (session) => {
    await UserModel.updateOne(
      { _id: id },
      { $set: { status }, ...(disabling ? { $inc: { sessionEpoch: 1 } } : {}) },
      { session },
    );
    // Checked again inside the transaction, after the write (two disables racing).
    if (guarded) {
      const others = await UserModel.exists({
        roleKey: { $in: lastGuardedRoles() },
        status: 'ACTIVE',
      }).session(session);
      if (!others) throw lastSuperAdmin();
    }
  });
  await ctx.audit({
    action: 'users.set-status',
    outcome: 'SUCCESS',
    targetId: id,
    meta: { status, reasonLength: reason.length },
  });
  return getAccount(id);
}
