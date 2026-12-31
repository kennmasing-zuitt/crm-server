import { AppError } from '../../../../core/errors/AppError.js';
import type { RequestContext } from '../../../../core/graphql/context.js';
import { requirePrincipal } from '../../../../shared/authz/requirePermission.js';
import { rolesPort } from '../../../roles/index.js';

const forbidden = () => new AppError('FORBIDDEN', 'You do not have access to this.');

interface Target {
  id?: string;
  roleKey: string;
}

/** The refusal is audited here (graft 7: category SECURITY, reason RANK). */
async function deny(ctx: RequestContext, action: string, target: Target): Promise<never> {
  await ctx
    .audit({
      action: 'security.denied-rank',
      outcome: 'DENIED',
      reason: 'RANK',
      category: 'SECURITY',
      targetType: target.id ? 'USER' : undefined,
      targetId: target.id,
      meta: { attempted: action, targetRoleKey: target.roleKey },
    })
    .catch(() => {});
  throw forbidden();
}

/**
 * Second layer after the field's key: the rank rule (graft 3). The caller acts on the target, or
 * gives an account the target role, only from a strictly higher rank; Super Admin on Super Admin
 * needs users:manage-admins.
 */
export async function assertCanManage(
  ctx: RequestContext,
  action: string,
  target: Target,
): Promise<void> {
  if (!rolesPort.canManage(ctx, target.roleKey)) await deny(ctx, action, target);
}

/** Unlock and 2FA reset follow the same rank rule as every other act on an account. */
export const assertCanAssist = assertCanManage;

/** Nobody changes their own status, authenticator or temporary password from the admin pages. */
export function assertNotSelf(ctx: RequestContext, targetId: string): void {
  if (requirePrincipal(ctx).id === targetId) {
    throw new AppError('CANNOT_MODIFY_SELF', 'You cannot do this to your own account.');
  }
}

export const actorId = (ctx: RequestContext): string => requirePrincipal(ctx).id;
