import { AppError } from '../../../../core/errors/AppError.js';
import type { RequestContext } from '../../../../core/graphql/context.js';
import type { Account } from '../../../../generated/graphql.js';
import { withTransaction } from '../../../../core/db/transaction.js';
import { ROLE_KEYS, rolesPort } from '../../../roles/index.js';
import { UserModel } from '../../db/user.model.js';
import type { SetAccountStatusInput } from '../../dto/users.zod.js';
import { assertCanManage, assertNotSelf } from './authorize.js';
import { getAccount, loadStored } from './load.js';

const ADMIN_MANAGER_KEY = 'users:manage-super-admins';
/** Role keys that can manage Super Admin accounts: at least one such account must stay active. */
const adminManagers = () =>
  ROLE_KEYS.filter((key) => rolesPort.permissionsFor(key).includes(ADMIN_MANAGER_KEY));

const lastSuperAdmin = () =>
  new AppError('LAST_SUPER_ADMIN', 'The last active Super Admin cannot be disabled.');

/** Disables or enables an account. Disabling ends every session of the account at once. */
export async function setAccountStatus(
  ctx: RequestContext,
  input: SetAccountStatusInput,
): Promise<Account> {
  const { id, status, reason } = input;
  const target = await loadStored(id);
  await assertCanManage(ctx, 'users.set-status', { id, roleKey: target.roleKey });
  if (target.status === status) return getAccount(id);

  const disabling = status === 'DISABLED';
  const managers = adminManagers();
  const guardsLast = disabling && managers.some((key) => key === target.roleKey);
  const others = { _id: { $ne: id }, roleKey: { $in: managers }, status: 'ACTIVE' as const };
  if (guardsLast && !(await UserModel.exists(others))) throw lastSuperAdmin();
  if (disabling) assertNotSelf(ctx, id);

  await withTransaction(async (session) => {
    await UserModel.updateOne(
      { _id: id },
      { $set: { status }, ...(disabling ? { $inc: { sessionEpoch: 1 } } : {}) },
      { session },
    );
    // Checked again inside the transaction, after the write.
    if (guardsLast && !(await UserModel.exists(others).session(session))) throw lastSuperAdmin();
  });
  await ctx.audit({
    action: 'users.set-status',
    outcome: 'SUCCESS',
    targetId: id,
    meta: { status, reason },
  });
  return getAccount(id);
}
