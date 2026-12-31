import type { PersonNameData } from '../../core/graphql/context.js';
import type { TemporaryPassword } from '../../generated/graphql.js';
import type { RoleKey } from '../roles/index.js';

/** An account as sign-in and the request context need it. Never carries a hash or a secret. */
export interface AuthUser {
  id: string;
  email: string;
  roleKey: RoleKey;
  status: 'ACTIVE' | 'DISABLED';
  name: PersonNameData;
  /** Sales roles only; null otherwise. */
  team: string | null;
  sessionEpoch: number;
  mustChangePassword: boolean;
  totpEnrolled: boolean;
  lastSignInAt: Date | null;
}

/** Lockout from security_settings (auth): N wrong in a row locks for lockMs. */
export interface LockoutPolicy {
  threshold: number;
  lockMs: number;
}

export interface TotpEnrolmentSecret {
  /** Base32, for manual entry. Returned once, never stored in the clear. */
  secret: string;
  otpauthUrl: string;
}

/** An account as other modules show it (owner pickers, titles, routing pools). */
export interface UserSummary {
  id: string;
  /** Display name, e.g. "Maria Santos". */
  name: string;
  email: string;
  roleKey: RoleKey;
  status: 'ACTIVE' | 'DISABLED';
  team: string | null;
}

/** A person as a record shows them (GraphQL UserRef, DECISIONS 16): no email, role or team. */
export interface UserRef {
  id: string;
  /** Display name, e.g. "Maria Santos". */
  name: string;
}

/** What other modules may ask of users. Frozen in slice 0; a change is a Staff PR. */
export interface UsersPort {
  /** One account, or null for an unknown or malformed id. Any status. */
  byId(id: string): Promise<UserSummary | null>;
  /** Accounts for the ids, in input order; unknown ids are left out. At most 200 ids. */
  describe(ids: readonly string[]): Promise<UserSummary[]>;
  /**
   * Ids of every ACTIVE sales account (Sales Manager, Sales Rep) on the user's team, the user
   * included when active. [] when the user has no team or does not exist.
   */
  teamOf(userId: string): Promise<string[]>;
  /** ACTIVE accounts of the role, by family then given name. */
  activeByRole(roleKey: RoleKey): Promise<UserSummary[]>;
  /**
   * The UserRef for a record's owner, assignee or author field. Any status: a disabled account
   * still resolves by its current display name. null for an unknown or malformed id.
   */
  refOf(id: string): Promise<UserRef | null>;
  /**
   * refOf for many ids (one query): first-occurrence input order, duplicates once, unknown and
   * malformed ids left out, at most 200 distinct ids. [] for [].
   */
  refsOf(ids: readonly string[]): Promise<UserRef[]>;

  getAuthUser(id: string): Promise<AuthUser | null>;
  /** The account with this email (trimmed, lower-cased), any status; null when none. */
  byEmail(email: string): Promise<AuthUser | null>;

  /**
   * Checks email + password with lockout (security_settings: lockoutThreshold wrong in a row
   * locks for lockoutMinutes). Throws INVALID_CREDENTIALS (unknown email and wrong password alike),
   * ACCOUNT_LOCKED, ACCOUNT_DISABLED or TEMP_PASSWORD_EXPIRED.
   */
  verifyCredentials(email: string, password: string): Promise<AuthUser>;
  /** Password check for an already signed-in user (change password). No lockout. */
  checkPassword(userId: string, password: string): Promise<boolean>;
  /** Stores a new permanent password, clears the temporary flag, ends every session (epoch + 1). */
  setPassword(userId: string, newPassword: string): Promise<AuthUser>;

  /** Stores a sealed pending secret (valid 15 minutes) and returns it for the QR code. */
  beginTotpEnrolment(userId: string): Promise<TotpEnrolmentSecret>;
  /** Verifies one code against the pending secret and activates it. Throws like consumeTotp. */
  confirmTotpEnrolment(userId: string, code: string): Promise<void>;
  /**
   * Accepts a code at most once: the matched 30 s step must be newer than the last accepted one,
   * so a code seen once (shoulder-surfed, replayed) cannot sign in again. Throws
   * INVALID_TOTP_CODE, or TOTP_LOCKED after lockoutThreshold wrong codes in a row.
   */
  consumeTotp(userId: string, code: string): Promise<void>;
  /**
   * Step-up (graft 4): a fresh code from the caller's own authenticator. No code ->
   * STEP_UP_REQUIRED; otherwise exactly consumeTotp (replay-proof, counts toward the lock).
   */
  requireStepUp(userId: string, code: string | undefined): Promise<void>;
  /** Wired once by src/compose/graph.ts: the lockout policy from security_settings (auth). */
  useLockoutPolicy(source: () => Promise<LockoutPolicy>): void;

  /** Ends every session of the user ("sign out everywhere"). */
  bumpSessionEpoch(userId: string): Promise<void>;
  recordSignIn(userId: string): Promise<void>;
  /** Creates the first Super Admin when none exists; null when one already does. */
  bootstrapSuperAdmin(email: string): Promise<TemporaryPassword | null>;
  /** Creates another Super Admin (operator script only). Throws EMAIL_TAKEN for a used email. */
  createSuperAdmin(email: string, name: PersonNameData): Promise<TemporaryPassword>;
}
