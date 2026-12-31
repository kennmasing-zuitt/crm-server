import { Types } from 'mongoose';

import { SessionModel } from '../../mods/auth/db/session.model.js';
import type { RoleKey } from '../../mods/roles/index.js';
import { type User, UserModel } from '../../mods/users/db/user.model.js';
import { hashPassword } from '../../shared/crypto/password.js';
import { seal } from '../../shared/crypto/secretBox.js';
import { newTotpSecret } from '../../shared/crypto/totp.js';
import { hashToken, newToken } from '../../shared/crypto/token.js';

export const TEST_PASSWORD = 'tatlong bibe sa sapa 2026';

const hashes = new Map<string, Promise<string>>();
/** argon2 is slow on purpose; hash each distinct test password once per file. */
function cachedHash(password: string): Promise<string> {
  let hash = hashes.get(password);
  if (!hash) hashes.set(password, (hash = hashPassword(password)));
  return hash;
}

const PEOPLE: Record<RoleKey, { given: string; family: string }> = {
  SUPER_ADMIN: { given: 'Maria Lourdes', family: 'Santos' },
  REGULAR_ADMIN: { given: 'Jose Ramon', family: 'Dela Cruz' },
  SUPPORT_ADMIN: { given: 'Angelica', family: 'Reyes' },
  SALES_MANAGER: { given: 'Antonio', family: 'Bautista' },
  SALES_REP: { given: 'Carmela', family: 'Villanueva' },
  MARKETING: { given: 'Rafael', family: 'Mendoza' },
  SUPPORT_AGENT: { given: 'Flordeliza', family: 'Torres' },
  VIEWER: { given: 'Marites', family: 'Castillo' },
};

let counter = 0;

export interface UserOptions {
  roleKey?: RoleKey;
  password?: string;
  /** Default true: an enrolled authenticator. false leaves the account at the QR step. */
  enrolled?: boolean;
  /** Extra or overriding stored fields. */
  fields?: Partial<User>;
}

export interface MadeUser {
  id: string;
  email: string;
  roleKey: RoleKey;
  password: string;
  /** Base32 TOTP secret; null when not enrolled. */
  totpSecret: string | null;
}

/** Inserts an account that has finished onboarding (permanent password, authenticator). */
export async function makeUser(options: UserOptions = {}): Promise<MadeUser> {
  const roleKey = options.roleKey ?? 'SALES_REP';
  const password = options.password ?? TEST_PASSWORD;
  const enrolled = options.enrolled ?? true;
  const _id = new Types.ObjectId();
  const id = String(_id);
  counter += 1;
  const person = PEOPLE[roleKey];
  const email = `${person.family.toLowerCase().replace(/\s+/g, '')}${counter}@crm.local`;
  const totpSecret = enrolled ? newTotpSecret() : null;
  await UserModel.create({
    _id,
    email,
    passwordHash: await cachedHash(password),
    passwordChangedAt: new Date(),
    mustChangePassword: false,
    roleKey,
    name: person,
    ...(totpSecret ? { totp: { secretEnc: seal(totpSecret, id), enabledAt: new Date() } } : {}),
    ...options.fields,
  });
  return { id, email, roleKey, password, totpSecret };
}

/** Deletes an account by email (tests that reuse one fixed email). */
export async function removeUserByEmail(email: string): Promise<void> {
  await UserModel.deleteMany({ email });
}

export interface SessionOptions {
  stage?: 'PASSWORD_CHANGE' | 'TOTP_ENROLMENT' | 'TOTP_CHALLENGE' | 'FULL';
  epoch?: number;
  lastSeenAt?: Date;
  absoluteExpiresAt?: Date;
}

/** Inserts a session row and returns its id and the cookie value. */
export async function makeSession(userId: string, options: SessionOptions = {}) {
  const token = newToken();
  const now = Date.now();
  const doc = await SessionModel.create({
    tokenHash: hashToken(token),
    userId,
    epoch: options.epoch ?? 0,
    stage: options.stage ?? 'FULL',
    lastSeenAt: options.lastSeenAt ?? new Date(now),
    absoluteExpiresAt: options.absoluteExpiresAt ?? new Date(now + 12 * 60 * 60 * 1000),
    ip: '127.0.0.1',
  });
  return { id: String(doc._id), token };
}
