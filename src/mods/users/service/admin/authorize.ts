import type { ClientSession } from 'mongoose';

import { AppError } from '../../../../core/errors/AppError.js';
import type { RequestContext } from '../../../../core/graphql/context.js';
import { requirePrincipal } from '../../../../shared/authz/requirePermission.js';
import { auditDenied } from '../../../../shared/authz/scope.js';
import { ROLE_KEYS, type RoleKey, rolesPort } from '../../../roles/index.js';
import { UserModel } from '../../db/user.model.js';
import { requireStepUp } from '../core/totp.js';

const forbidden = () => new AppError('FORBIDDEN', 'You do not have access to this.');

interface Target {
  id?: string;
  roleKey: string;
}

/**
 * The rank rule (graft 3), after the field's own key: the caller acts on the target account, or
 * gives an account the target role, only from a strictly higher rank; Super Admin on Super Admin
 * needs users:manage-admins. A refusal is FORBIDDEN, audited DENIED with reason RANK.
 */
export async function assertCanManage(ctx: RequestContext, target: Target): Promise<void> {
  if (rolesPort.canManage(ctx, target.roleKey)) return;
  await auditDenied(ctx, 'RANK', { targetUserId: target.id }).catch(() => {});
  throw forbidden();
}

/** Graft 3: nobody acts on their own account from the admin pages. */
export function assertNotSelf(ctx: RequestContext, targetId: string): void {
  if (requirePrincipal(ctx).id === targetId) {
    throw new AppError('CANNOT_MODIFY_SELF', 'You cannot do this to your own account.');
  }
}

/** Graft 4: a fresh TOTP code of the caller, when any of the roles involved is admin-kind. */
export async function stepUpFor(
  ctx: RequestContext,
  roleKeys: readonly string[],
  code: string | undefined,
): Promise<void> {
  if (!roleKeys.some((roleKey) => rolesPort.kindOf(roleKey) === 'ADMIN')) return;
  await requireStepUp(requirePrincipal(ctx).id, code);
}

const PEER_KEY = 'users:manage-admins';
/** Roles whose holders may act on Super Admins: at least one such account must stay active. */
export const lastGuardedRoles = (): RoleKey[] =>
  ROLE_KEYS.filter((key) => rolesPort.holds(key, PEER_KEY));

/** True when the account is the last ACTIVE holder of users:manage-admins (the last SA). */
export async function isLastSuperAdmin(id: string, roleKey: string): Promise<boolean> {
  const roles = lastGuardedRoles();
  if (!roles.some((role) => role === roleKey)) return false;
  const others = await UserModel.exists({
    _id: { $ne: id },
    roleKey: { $in: roles },
    status: 'ACTIVE',
  });
  return !others;
}

/**
 * Inside the transaction that takes `id` out of the guarded roles (disable, demote): claims
 * another active guarded account by writing to it. Two transactions that each remove one of the
 * last two Super Admins then write the same document, so MongoDB aborts one with a write conflict
 * (snapshot isolation alone would let both commit); its retry finds no other and throws.
 */
export async function claimAnotherSuperAdmin(id: string, session: ClientSession): Promise<void> {
  const other = await UserModel.findOneAndUpdate(
    { _id: { $ne: id }, roleKey: { $in: lastGuardedRoles() }, status: 'ACTIVE' },
    { $set: { updatedAt: new Date() } },
    { session, timestamps: false },
  )
    .select('_id')
    .lean();
  if (!other) throw lastSuperAdmin();
}

export const lastSuperAdmin = () =>
  new AppError('LAST_SUPER_ADMIN', 'The last active Super Admin must stay a Super Admin.');

export const actorId = (ctx: RequestContext): string => requirePrincipal(ctx).id;
