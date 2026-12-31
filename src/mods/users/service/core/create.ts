import { Types } from 'mongoose';

import type { PersonNameData } from '../../../../core/graphql/context.js';
import type { TemporaryPassword } from '../../../../generated/graphql.js';
import { hashPassword } from '../../../../shared/crypto/password.js';
import { newTempPassword, tempPasswordExpiry } from '../../../../shared/crypto/tempPassword.js';
import type { RoleKey } from '../../../roles/index.js';
import { UserModel } from '../../db/user.model.js';

export interface NewUser {
  email: string;
  name: PersonNameData;
  roleKey: RoleKey;
  createdBy?: string;
}

/**
 * Inserts an account with a temporary password (five words, valid 72 h, must be changed at first
 * sign-in). The clear value is returned once and never stored. A unique-index error (email)
 * propagates as E11000 for the caller to map.
 */
export async function createUserWithTempPassword(
  input: NewUser,
): Promise<{ id: string; temporaryPassword: TemporaryPassword }> {
  const value = newTempPassword();
  const expiresAt = tempPasswordExpiry();
  const doc = await UserModel.create({
    _id: new Types.ObjectId(),
    email: input.email,
    name: input.name,
    roleKey: input.roleKey,
    createdBy: input.createdBy,
    passwordHash: await hashPassword(value),
    passwordChangedAt: new Date(),
    mustChangePassword: true,
    tempPasswordExpiresAt: expiresAt,
  });
  return { id: String(doc._id), temporaryPassword: { value, expiresAt } };
}

/** The first Super Admin, from BOOTSTRAP_ADMIN_EMAIL. Does nothing when one already exists. */
export async function bootstrapSuperAdmin(email: string): Promise<TemporaryPassword | null> {
  if (await UserModel.exists({ roleKey: 'SUPER_ADMIN' })) return null;
  const created = await createUserWithTempPassword({
    email,
    name: { given: 'System', family: 'Administrator' },
    roleKey: 'SUPER_ADMIN',
  });
  return created.temporaryPassword;
}

export async function bumpSessionEpoch(userId: string): Promise<void> {
  await UserModel.updateOne({ _id: userId }, { $inc: { sessionEpoch: 1 } });
}

export async function recordSignIn(userId: string): Promise<void> {
  await UserModel.updateOne({ _id: userId }, { $set: { 'login.lastAt': new Date() } });
}
