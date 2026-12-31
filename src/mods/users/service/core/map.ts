import type { RoleKey } from '../../../roles/index.js';
import type { User } from '../../db/user.model.js';
import type { AuthUser } from '../../users.port.js';

type Stored = Pick<User, 'email' | 'roleKey' | 'status' | 'name' | 'sessionEpoch' | 'team'> &
  Pick<User, 'mustChangePassword' | 'totp' | 'login'> & { _id: unknown };

export const AUTH_FIELDS =
  'email roleKey status name team sessionEpoch mustChangePassword totp.enabledAt login';

export function toAuthUser(doc: Stored): AuthUser {
  return {
    id: String(doc._id),
    email: doc.email,
    roleKey: doc.roleKey as RoleKey,
    status: doc.status,
    name: {
      given: doc.name.given,
      middle: doc.name.middle ?? null,
      family: doc.name.family,
      suffix: doc.name.suffix ?? null,
    },
    team: doc.team ?? null,
    sessionEpoch: doc.sessionEpoch,
    mustChangePassword: doc.mustChangePassword,
    totpEnrolled: doc.totp?.enabledAt != null,
    lastSignInAt: doc.login?.lastAt ?? null,
  };
}
