import type { Principal } from '../../../core/graphql/context.js';
import { displayName } from '../../../shared/person/name.js';
import type { AuthUser } from '../../users/index.js';
import type { RequestIdentity } from '../auth.port.js';

export const ANONYMOUS: RequestIdentity = {
  session: null,
  principal: null,
  permissions: new Set<string>(),
  scopes: new Map(),
};

export function toPrincipal(user: AuthUser): Principal {
  return {
    id: user.id,
    email: user.email,
    roleKey: user.roleKey,
    name: user.name,
    team: user.team,
    lastSignInAt: user.lastSignInAt,
  };
}

/** Audit actor for a person who is known but whose session is not FULL yet. */
export const actorOf = (user: AuthUser) => ({
  id: user.id,
  name: displayName(user.name),
  roleKey: user.roleKey,
});
