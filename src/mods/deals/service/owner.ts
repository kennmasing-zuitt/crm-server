import { AppError } from '../../../core/errors/AppError.js';
import type { PortCaller } from '../../../core/module.js';
import { auditDenied, ownerInScope } from '../../../shared/authz/scope.js';
import { rolesPort } from '../../roles/index.js';
import { usersPort } from '../../users/index.js';
import type { DealKey } from './scope.js';

const notEligible = () =>
  new AppError('OWNER_NOT_ELIGIBLE', 'Pick an active sales account you may assign deals to.');

/**
 * A deal owner must be an ACTIVE sales account (rolesPort.teamRoles) inside the caller's scope of
 * `key`: deals:write for createDeal (a rep owns only their own deals), deals:reassign for
 * reassignDeal (a Sales Manager: their team; admins: every sales account). Anything else is
 * OWNER_NOT_ELIGIBLE; an eligible account outside the caller's scope is also audited (SCOPE).
 */
export async function assertEligibleOwner(
  ctx: PortCaller,
  key: DealKey,
  ownerId: string,
): Promise<void> {
  const user = await usersPort.byId(ownerId);
  if (!user || user.status !== 'ACTIVE' || !rolesPort.teamRoles().includes(user.roleKey)) {
    throw notEligible();
  }
  if (!(await ownerInScope(ctx, key, ownerId))) {
    await auditDenied(ctx, 'SCOPE', { key, targetUserId: ownerId });
    throw notEligible();
  }
}
