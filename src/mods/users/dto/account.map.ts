import type { Account } from '../../../generated/graphql.js';
import { toPersonName } from '../../../shared/person/name.js';
import { type RoleKey, rolesPort } from '../../roles/index.js';
import type { User } from '../db/user.model.js';

export type StoredAccount = Pick<
  User,
  'email' | 'name' | 'roleKey' | 'status' | 'mustChangePassword' | 'team'
> & {
  _id: unknown;
  createdAt: Date;
  login?: { lockedUntil?: Date | null; lastAt?: Date | null } | null;
  totp?: { enabledAt?: Date | null; lockedUntil?: Date | null } | null;
};

/** Everything toAccount reads. Never a hash or a sealed secret. */
export const ACCOUNT_FIELDS =
  'email name roleKey team status mustChangePassword createdAt ' +
  'login.lockedUntil login.lastAt totp.enabledAt totp.lockedUntil';

/** The later of the password lock and the code lock, when still in force. */
function lockedUntil(doc: StoredAccount, now: Date): Date | null {
  const locks = [doc.login?.lockedUntil, doc.totp?.lockedUntil].filter(
    (until): until is Date => until != null && until > now,
  );
  if (locks.length === 0) return null;
  return new Date(Math.max(...locks.map((until) => until.getTime())));
}

export function toAccount(doc: StoredAccount, now = new Date()): Account {
  return {
    id: String(doc._id),
    email: doc.email,
    name: toPersonName(doc.name),
    roleKey: doc.roleKey as RoleKey,
    roleLabel: rolesPort.labelOf(doc.roleKey),
    team: doc.team ?? null,
    status: doc.status,
    totpEnrolled: doc.totp?.enabledAt != null,
    mustChangePassword: doc.mustChangePassword,
    lockedUntil: lockedUntil(doc, now),
    lastSignInAt: doc.login?.lastAt ?? null,
    createdAt: doc.createdAt,
  };
}
