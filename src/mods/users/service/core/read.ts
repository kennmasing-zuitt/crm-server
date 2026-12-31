import { isValidObjectId } from 'mongoose';

import { UserModel } from '../../db/user.model.js';
import type { AuthUser } from '../../users.port.js';
import { AUTH_FIELDS, toAuthUser } from './map.js';

export async function getAuthUser(id: string): Promise<AuthUser | null> {
  if (!isValidObjectId(id)) return null;
  const doc = await UserModel.findById(id).select(AUTH_FIELDS).lean();
  return doc ? toAuthUser(doc) : null;
}

export async function byEmail(email: string): Promise<AuthUser | null> {
  if (typeof email !== 'string' || email.length > 254) return null;
  const doc = await UserModel.findOne({ email: email.trim().toLowerCase() })
    .select(AUTH_FIELDS)
    .lean();
  return doc ? toAuthUser(doc) : null;
}
