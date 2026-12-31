import type { RequestContext } from '../../../../core/graphql/context.js';
import type { AccountOption } from '../../../../generated/graphql.js';
import { scopeFilter } from '../../../../shared/authz/scope.js';
import { displayName } from '../../../../shared/person/name.js';
import { type RoleKey, rolesPort } from '../../../roles/index.js';
import { UserModel } from '../../db/user.model.js';

type Row = {
  _id: unknown;
  roleKey: string;
  team?: string | null;
  name: { given: string; middle?: string | null; family: string; suffix?: string | null };
};

const toOption = (row: Row): AccountOption => ({
  id: String(row._id),
  name: displayName(row.name),
  roleKey: row.roleKey as RoleKey,
  team: row.team ?? null,
});

async function active(filter: Record<string, unknown>): Promise<AccountOption[]> {
  const rows = await UserModel.find({ ...filter, status: 'ACTIVE' })
    .select('roleKey team name')
    .collation({ locale: 'en', strength: 2 })
    .sort({ 'name.family': 1, 'name.given': 1, _id: 1 })
    .lean<Row[]>();
  return rows.map(toOption);
}

/**
 * assignableOwners [deals:reassign]: active sales accounts, under the caller's own scope of
 * deals:reassign (ALL: everyone; TEAM: my team). The scope is the repository filter on _id.
 */
export async function assignableOwners(ctx: RequestContext): Promise<AccountOption[]> {
  const scope = await scopeFilter(ctx, 'deals:reassign', '_id');
  return active({ ...scope, roleKey: { $in: rolesPort.teamRoles() } });
}

/** supportAgents [tickets:configure]: active ticket agents (the routing pool picker). */
export function supportAgents(): Promise<AccountOption[]> {
  return active({ roleKey: { $in: rolesPort.agentRoles() } });
}
