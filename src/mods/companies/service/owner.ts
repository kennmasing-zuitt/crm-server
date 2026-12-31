import { AppError } from '../../../core/errors/AppError.js';
import type { PortCaller } from '../../../core/graphql/context.js';
import { ownerInScope } from '../../../shared/authz/scope.js';
import { rolesPort } from '../../roles/index.js';
import { type UserRef, usersPort } from '../../users/index.js';

// Shared with contacts (same owner) through the companies index.

/**
 * A record owner must be an ACTIVE account whose role holds the write key (it can edit what it
 * owns) and who is inside the caller's scope of that key. Otherwise OWNER_NOT_ELIGIBLE.
 */
export async function assertOwnerEligible(
  ctx: PortCaller,
  key: 'contacts:write' | 'companies:write',
  ownerId: string,
): Promise<void> {
  const user = await usersPort.byId(ownerId);
  const ok =
    user !== null &&
    user.status === 'ACTIVE' &&
    rolesPort.holds(user.roleKey, key) &&
    (await ownerInScope(ctx, key, ownerId));
  if (!ok) {
    throw new AppError('OWNER_NOT_ELIGIBLE', 'This owner cannot be assigned.', {
      fields: [
        { path: 'input.ownerId', rule: 'not_eligible', message: 'This owner cannot be assigned.' },
      ],
    });
  }
}

/** UserRef per owner id (one query); an id the directory no longer resolves keeps its id. */
export async function ownerRefs(ids: readonly string[]): Promise<Map<string, UserRef>> {
  const refs = await usersPort.refsOf([...new Set(ids)]);
  const map = new Map(refs.map((ref) => [ref.id, ref]));
  for (const id of ids) if (!map.has(id)) map.set(id, { id, name: 'Unknown account' });
  return map;
}
