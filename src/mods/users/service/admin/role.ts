import { withTransaction } from '../../../../core/db/transaction.js';
import type { RequestContext } from '../../../../core/graphql/context.js';
import type { Account } from '../../../../generated/graphql.js';
import { UserModel } from '../../db/user.model.js';
import type { ChangeAccountRoleInput } from '../../dto/users.zod.js';
import {
  assertCanManage,
  assertNotSelf,
  isLastSuperAdmin,
  lastGuardedRoles,
  lastSuperAdmin,
  stepUpFor,
} from './authorize.js';
import { getAccount, loadStored } from './load.js';

// The one update allowed to touch the locked roleKey (shared/db/immutable.ts).
const UNLOCK_ROLE = { unlockFields: ['roleKey'] } as Record<string, unknown>;
import { teamFor } from './team.js';

/**
 * Gives an account another role (promote / demote). Checks, in order: not self, the rank rule on
 * the current and on the new role, the team rule, step-up when either role is admin-kind, and
 * the last active Super Admin. Ends every session of the account (its permissions changed).
 */
export async function changeAccountRole(
  ctx: RequestContext,
  input: ChangeAccountRoleInput,
): Promise<Account> {
  const { id, roleKey } = input;
  const target = await loadStored(id);
  assertNotSelf(ctx, id);
  await assertCanManage(ctx, { id, roleKey: target.roleKey });
  await assertCanManage(ctx, { id, roleKey });
  const team = teamFor(roleKey, input.team);
  if (roleKey === target.roleKey && team === (target.team ?? undefined)) return getAccount(id);
  await stepUpFor(ctx, [target.roleKey, roleKey], input.stepUpCode);
  const leavesGuard = !lastGuardedRoles().some((role) => role === roleKey);
  if (leavesGuard && (await isLastSuperAdmin(id, target.roleKey))) throw lastSuperAdmin();

  await withTransaction(async (session) => {
    await UserModel.updateOne(
      { _id: id },
      {
        $set: { roleKey, ...(team ? { team } : {}) },
        ...(team ? {} : { $unset: { team: 1 } }),
        $inc: { sessionEpoch: 1 },
      },
      { session, runValidators: true, ...UNLOCK_ROLE },
    );
    // Checked again inside the transaction, after the write (two demotions racing).
    if (leavesGuard && target.status === 'ACTIVE') {
      const others = await UserModel.exists({
        roleKey: { $in: lastGuardedRoles() },
        status: 'ACTIVE',
      }).session(session);
      if (!others) throw lastSuperAdmin();
    }
  });
  await ctx.audit({
    action: 'users.change-role',
    outcome: 'SUCCESS',
    targetId: id,
    meta: { from: target.roleKey, to: roleKey },
  });
  return getAccount(id);
}
