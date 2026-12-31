import { isValidObjectId } from 'mongoose';

import type { PersonNameData } from '../../../../core/graphql/context.js';
import { displayName } from '../../../../shared/person/name.js';
import { UserModel } from '../../db/user.model.js';
import type { UserRef } from '../../users.port.js';
import { MAX_DESCRIBE_IDS } from './directory.js';

type Row = { _id: unknown; name: PersonNameData };

const toRef = (row: Row): UserRef => ({ id: String(row._id), name: displayName(row.name) });

/** UsersPort.refOf: any status, so a disabled owner still shows by name. */
export async function refOf(id: string): Promise<UserRef | null> {
  if (!isValidObjectId(id)) return null;
  const row = await UserModel.findById(id).select('name').lean<Row>();
  return row ? toRef(row) : null;
}

/** UsersPort.refsOf: one query, first-occurrence order, unknown ids left out. */
export async function refsOf(ids: readonly string[]): Promise<UserRef[]> {
  const valid = [...new Set(ids)].filter((id) => isValidObjectId(id)).slice(0, MAX_DESCRIBE_IDS);
  if (!valid.length) return [];
  const rows = await UserModel.find({ _id: { $in: valid } })
    .select('name')
    .lean<Row[]>();
  const byKey = new Map(rows.map((row) => [String(row._id), toRef(row)]));
  return valid.map((id) => byKey.get(id)).filter((ref): ref is UserRef => ref !== undefined);
}
