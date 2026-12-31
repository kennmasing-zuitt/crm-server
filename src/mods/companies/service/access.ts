import type { PortCaller } from '../../../core/graphql/context.js';
import type { ClientSession } from 'mongoose';
import { notFoundInScope, ownerInScope } from '../../../shared/authz/scope.js';
import { CompanyModel } from '../db/company.model.js';
import { COMPANY_FIELDS, type CompanyRow } from '../dto/company.map.js';

export type CompanyKey = 'companies:read' | 'companies:write';

/**
 * One company inside the caller's scope of `key` (archived included), or NOT_FOUND audited as
 * SCOPE: an id outside the scope is indistinguishable from an unknown one (graft 8).
 */
export async function loadCompany(
  ctx: PortCaller,
  id: string,
  key: CompanyKey,
  session?: ClientSession,
): Promise<CompanyRow> {
  const row = await CompanyModel.findById(id)
    .select(COMPANY_FIELDS)
    .session(session ?? null)
    .lean<CompanyRow>();
  if (!row || !(await ownerInScope(ctx, key, String(row.ownerId)))) {
    throw await notFoundInScope(ctx, 'Company', { type: 'COMPANY', id }, key);
  }
  return row;
}
