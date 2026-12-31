import type { RequestContext } from '../../../../core/graphql/context.js';
import type { Account } from '../../../../generated/graphql.js';
import { rolesPort } from '../../../roles/index.js';
import { UserModel } from '../../db/user.model.js';
import type { UpdateAccountInput } from '../../dto/users.zod.js';
import { assertCanManage, assertNotSelf } from './authorize.js';
import { mapDuplicate } from './duplicate.js';
import { getAccount, loadStored } from './load.js';
import { teamFor } from './team.js';
import { compact } from './values.js';

/** Changes email, name or (sales roles) team. The role changes only through changeAccountRole. */
export async function updateAccount(
  ctx: RequestContext,
  id: string,
  input: UpdateAccountInput,
): Promise<Account> {
  const target = await loadStored(id);
  assertNotSelf(ctx, id);
  await assertCanManage(ctx, { id, roleKey: target.roleKey });
  const set: Record<string, unknown> = {};
  if (input.email && input.email !== target.email) set.email = input.email;
  if (input.name) set.name = compact(input.name);
  if (input.team !== undefined && input.team !== target.team) {
    set.team = teamFor(target.roleKey, input.team);
  }
  const changed = Object.keys(set);
  if (changed.length === 0) return getAccount(id);
  // A team change moves the T scope of the account at once: end its sessions.
  const epoch = 'team' in set && rolesPort.hasTeam(target.roleKey) ? { sessionEpoch: 1 } : null;
  await UserModel.updateOne(
    { _id: id },
    { $set: set, ...(epoch ? { $inc: epoch } : {}) },
    { runValidators: true },
  ).catch((error: unknown) => {
    throw mapDuplicate(error);
  });
  await ctx.audit({ action: 'users.update', outcome: 'SUCCESS', targetId: id, meta: { changed } });
  return getAccount(id);
}
