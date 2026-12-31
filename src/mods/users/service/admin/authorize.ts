import { AppError } from '../../../../core/errors/AppError.js';
import type { RequestContext } from '../../../../core/graphql/context.js';
import { requirePrincipal } from '../../../../shared/authz/requirePermission.js';
import { rolesPort } from '../../../roles/index.js';

const forbidden = () => new AppError('FORBIDDEN', 'You do not have access to this.');

interface Target {
  id?: string;
  roleKey: string;
}

/** The refusal is audited here: the guard only audits a refusal of the field's own key. */
async function deny(ctx: RequestContext, action: string, target: Target): Promise<never> {
  const event = { action, outcome: 'DENIED' as const, targetId: target.id };
  await ctx.audit({ ...event, meta: { targetRoleKey: target.roleKey } }).catch(() => {});
  throw forbidden();
}

/**
 * Second layer after the field's users:manage: a Super Admin account needs
 * users:manage-super-admins (a Regular Admin manages every other account).
 */
export async function assertCanManage(
  ctx: RequestContext,
  action: string,
  target: Target,
): Promise<void> {
  if (!rolesPort.canManage(ctx, target.roleKey)) await deny(ctx, action, target);
}

/**
 * Second layer after the field's users:unlock or users:reset-totp: a Super Admin account needs
 * users:manage-super-admins; every other target passes.
 */
export async function assertCanAssist(
  ctx: RequestContext,
  action: string,
  target: Target,
): Promise<void> {
  if (!rolesPort.canAssist(ctx, target.roleKey)) await deny(ctx, action, target);
}

/** Nobody changes their own status, authenticator or temporary password from the admin pages. */
export function assertNotSelf(ctx: RequestContext, targetId: string): void {
  if (requirePrincipal(ctx).id === targetId) {
    throw new AppError('CANNOT_MODIFY_SELF', 'You cannot do this to your own account.');
  }
}

export const actorId = (ctx: RequestContext): string => requirePrincipal(ctx).id;
