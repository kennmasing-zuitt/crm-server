import type { RequestContext } from '../../../core/graphql/context.js';
import type { AuthState, Me } from '../../../generated/graphql.js';
import { requirePrincipal } from '../../../shared/authz/requirePermission.js';
import { toPersonName } from '../../../shared/person/name.js';
import { type RoleKey, rolesPort } from '../../roles/index.js';
import type { AuthUser } from '../../users/index.js';
import { toPrincipal } from './identity.js';

type Identity = Pick<RequestContext, 'principal' | 'permissions'>;

/** The signed-in person, with the permission keys of their role. */
export function toMe(ctx: Identity): Me {
  const who = requirePrincipal(ctx);
  return {
    id: who.id,
    email: who.email,
    name: toPersonName(who.name),
    roleKey: who.roleKey as RoleKey,
    roleLabel: rolesPort.labelOf(who.roleKey),
    permissions: [...ctx.permissions].sort(),
    lastSignInAt: who.lastSignInAt,
  };
}

/** `me` for a user who has just reached FULL in this request (the context was built before). */
export function meOf(user: AuthUser): Me {
  return toMe({
    principal: toPrincipal(user),
    permissions: new Set(rolesPort.permissionsFor(user.roleKey)),
  });
}

export function authState(ctx: RequestContext): AuthState {
  return {
    stage: ctx.session?.stage ?? null,
    me: ctx.session?.stage === 'FULL' && ctx.principal ? toMe(ctx) : null,
  };
}
