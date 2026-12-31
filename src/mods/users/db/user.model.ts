import { type HydratedDocument, type InferSchemaType, model, Schema } from 'mongoose';

import { baseOptions, ObjectId, valueOptions } from '../../../core/db/schema.js';
import { lockFields } from '../../../shared/db/immutable.js';
import { personNameSchema } from '../../../shared/db/personName.js';
import { ROLE_KEYS } from '../../roles/index.js';

export const ACCOUNT_STATUSES = ['ACTIVE', 'DISABLED'] as const;
export const USER_LIMITS = { email: 254, team: 40 } as const;

const loginSchema = new Schema(
  { failedCount: { type: Number, default: 0 }, lockedUntil: Date, lastAt: Date },
  valueOptions,
);

const totpSchema = new Schema(
  {
    /** Sealed by shared/crypto/secretBox with the user id as AAD; starts with "k1.". */
    secretEnc: { type: String, select: false },
    pendingSecretEnc: { type: String, select: false },
    pendingAt: Date,
    /** Set on confirm; absent = not enrolled. */
    enabledAt: Date,
    /** Last accepted 30 s step (replay protection). */
    lastStep: Number,
    failedCount: { type: Number, default: 0 },
    lockedUntil: Date,
  },
  valueOptions,
);

export const userSchema = new Schema(
  {
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: USER_LIMITS.email,
    },
    /** argon2id PHC string. */
    passwordHash: { type: String, required: true, select: false },
    passwordChangedAt: { type: Date, required: true },
    /** True while the password is a temporary one. */
    mustChangePassword: { type: Boolean, default: true },
    tempPasswordExpiresAt: Date,
    /** Changed only by service/admin/role.ts (unlockFields): every other update throws. */
    roleKey: { type: String, enum: ROLE_KEYS, required: true },
    status: { type: String, enum: ACCOUNT_STATUSES, default: 'ACTIVE' },
    name: { type: personNameSchema, required: true },
    /** Sales team (Sales Manager and Sales Rep only), e.g. "NCR". T scope = same team. */
    team: { type: String, trim: true, minlength: 1, maxlength: USER_LIMITS.team },
    /** +1 ends every session of the user. */
    sessionEpoch: { type: Number, default: 0 },
    login: { type: loginSchema, default: () => ({}) },
    totp: { type: totpSchema, default: () => ({}) },
    /** Absent for the bootstrapped Super Admin. */
    createdBy: ObjectId,
  },
  { ...baseOptions, collection: 'users' },
);

userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ roleKey: 1, status: 1, 'name.family': 1 });
userSchema.index({ team: 1, roleKey: 1 });

// A projection that includes the whole `totp` sub-document would carry the sealed secrets along
// (select: false cannot hide a child of an included parent). Narrow it to the safe fields; the
// secrets come back only when asked for by name (+totp.secretEnc).
const SAFE_TOTP = ['pendingAt', 'enabledAt', 'lastStep', 'failedCount', 'lockedUntil'];
userSchema.pre(['find', 'findOne', 'findOneAndUpdate'], function () {
  const projection = this.projection() as Record<string, unknown> | null;
  if (!projection || !projection.totp) return;
  const narrowed = { ...projection };
  delete narrowed.totp;
  for (const field of SAFE_TOTP) narrowed[`totp.${field}`] = 1;
  this.projection(narrowed);
});

// The role changes only through changeAccountRole (rank rule, step-up, last Super Admin): any
// other update operation that touches it throws.
lockFields(userSchema, ['roleKey']);

export type User = InferSchemaType<typeof userSchema>;
export type UserDoc = HydratedDocument<User>;
export const UserModel = model('User', userSchema);
