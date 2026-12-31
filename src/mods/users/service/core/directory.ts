import { isValidObjectId } from 'mongoose';

import { displayName } from '../../../../shared/person/name.js';
import type { RoleKey } from '../../../roles/index.js';
import { rolesPort } from '../../../roles/index.js';
import { UserModel } from '../../db/user.model.js';
import type { UserSummary } from '../../users.port.js';

const SUMMARY_FIELDS = 'email roleKey status name team';
export const MAX_DESCRIBE_IDS = 200;

type Row = {
  _id: unknown;
  email: string;
  roleKey: string;
  status: 'ACTIVE' | 'DISABLED';
  name: { given: string; middle?: string | null; family: string; suffix?: string | null };
  team?: string | null;
};

const toSummary = (row: Row): UserSummary => ({
  id: String(row._id),
  name: displayName(row.name),
  email: row.email,
  roleKey: row.roleKey as RoleKey,
  status: row.status,
  team: row.team ?? null,
});

export async function byId(id: string): Promise<UserSummary | null> {
  if (!isValidObjectId(id)) return null;
  const row = await UserModel.findById(id).select(SUMMARY_FIELDS).lean<Row>();
  return row ? toSummary(row) : null;
}

export async function describe(ids: readonly string[]): Promise<UserSummary[]> {
  const valid = [...new Set(ids)].filter((id) => isValidObjectId(id)).slice(0, MAX_DESCRIBE_IDS);
  if (!valid.length) return [];
  const rows = await UserModel.find({ _id: { $in: valid } })
    .select(SUMMARY_FIELDS)
    .lean<Row[]>();
  const byKey = new Map(rows.map((row) => [String(row._id), toSummary(row)]));
  return ids.map((id) => byKey.get(id)).filter((u): u is UserSummary => u !== undefined);
}

export async function teamOf(userId: string): Promise<string[]> {
  const me = await byId(userId);
  if (!me?.team || !rolesPort.hasTeam(me.roleKey)) return [];
  const rows = await UserModel.find({
    team: me.team,
    status: 'ACTIVE',
    roleKey: { $in: rolesPort.teamRoles() },
  })
    .select('_id')
    .lean<Array<{ _id: unknown }>>();
  return rows.map((row) => String(row._id));
}

export async function activeByRole(roleKey: RoleKey): Promise<UserSummary[]> {
  const rows = await UserModel.find({ roleKey, status: 'ACTIVE' })
    .select(SUMMARY_FIELDS)
    .sort({ 'name.family': 1, 'name.given': 1 })
    .lean<Row[]>();
  return rows.map(toSummary);
}
