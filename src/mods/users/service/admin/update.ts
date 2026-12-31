import type { RequestContext } from '../../../../core/graphql/context.js';
import type { Account } from '../../../../generated/graphql.js';
import { UserModel } from '../../db/user.model.js';
import type { UpdateAccountInput } from '../../dto/users.zod.js';
import { assertCanManage } from './authorize.js';
import { mapDuplicate } from './duplicate.js';
import { getAccount, loadStored } from './load.js';
import { compact } from './values.js';

/** Changes email or name. The role is fixed at creation. */
export async function updateAccount(
  ctx: RequestContext,
  id: string,
  input: UpdateAccountInput,
): Promise<Account> {
  const target = await loadStored(id);
  await assertCanManage(ctx, 'users.update', { id, roleKey: target.roleKey });
  const set: Record<string, unknown> = {};
  if (input.email && input.email !== target.email) set.email = input.email;
  if (input.name) set.name = compact(input.name);
  const changed = Object.keys(set);
  if (changed.length === 0) return getAccount(id);
  await UserModel.updateOne({ _id: id }, { $set: set }, { runValidators: true }).catch(
    (error: unknown) => {
      throw mapDuplicate(error);
    },
  );
  await ctx.audit({ action: 'users.update', outcome: 'SUCCESS', targetId: id, meta: { changed } });
  return getAccount(id);
}
