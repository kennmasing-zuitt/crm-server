import type { PortCaller } from '../../../core/graphql/context.js';
import type { CompanyPage } from '../../../generated/graphql.js';
import { scopeFilter } from '../../../shared/authz/scope.js';
import { CompanyModel } from '../db/company.model.js';
import { COMPANY_FIELDS, type CompanyRow, toCompanyDto } from '../dto/company.map.js';
import type { CompaniesInput } from '../dto/company.zod.js';
import { ownerRefs } from './owner.js';
import { afterFilter, decodeCursor, encodeCursor, NAME_COLLATION } from './cursor.js';
import { prefixClauses, queryWords } from './text.js';

/** companies(filter): the caller's companies:read scope AND the filter, by name then id. */
export async function listCompanies(ctx: PortCaller, input: CompaniesInput): Promise<CompanyPage> {
  const { filter, first, cursor } = input;
  const scope = await scopeFilter(ctx, 'companies:read', 'ownerId');
  const and: Record<string, unknown>[] = [scope, { archived: filter.archived }];
  if (filter.ownerId) and.push({ ownerId: filter.ownerId });
  if (filter.industry) and.push({ industry: filter.industry });
  if (filter.size) and.push({ size: filter.size });
  if (filter.q) and.push(...prefixClauses(queryWords(filter.q)));
  const where = { $and: and };
  const after = cursor ? decodeCursor(cursor, 1) : null;
  const paged = after ? { $and: [...and, afterFilter(['name'], after.values, after.id)] } : where;
  const [rows, total] = await Promise.all([
    CompanyModel.find(paged)
      .select(COMPANY_FIELDS)
      .collation(NAME_COLLATION)
      .sort({ name: 1, _id: 1 })
      .limit(first + 1)
      .lean<CompanyRow[]>(),
    CompanyModel.countDocuments(where).collation(NAME_COLLATION),
  ]);
  const page = rows.slice(0, first);
  const owners = await ownerRefs(page.map((row) => String(row.ownerId)));
  const last = page.at(-1);
  return {
    items: page.map((row) => toCompanyDto(row, owners)),
    total,
    nextCursor: rows.length > first && last ? encodeCursor([last.name], String(last._id)) : null,
  };
}
