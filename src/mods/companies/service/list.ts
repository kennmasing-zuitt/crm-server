import type { PortCaller } from '../../../core/graphql/context.js';
import type { CompanyPage } from '../../../generated/graphql.js';
import { scopeFilter } from '../../../shared/authz/scope.js';
import { CompanyModel } from '../db/company.model.js';
import { COMPANY_FIELDS, type CompanyRow, toCompanyDto } from '../dto/company.map.js';
import type { CompaniesInput } from '../dto/company.zod.js';
import { ownerRefs } from './owner.js';
import { listOrder } from './listSort.js';
import { prefixClauses, queryWords } from './text.js';

/**
 * companies(filter, sort): the caller's companies:read scope AND the filter, in `sort` order
 * (default name A-Z) with _id as the tiebreak (keyset cursor).
 */
export async function listCompanies(ctx: PortCaller, input: CompaniesInput): Promise<CompanyPage> {
  const { filter, first, cursor } = input;
  const order = listOrder<CompanyRow>(input.sort, ['name'], (row) => [row.name]);
  const scope = await scopeFilter(ctx, 'companies:read', 'ownerId');
  const and: Record<string, unknown>[] = [scope, { archived: filter.archived }];
  if (filter.ownerId) and.push({ ownerId: filter.ownerId });
  if (filter.industry) and.push({ industry: filter.industry });
  if (filter.size) and.push({ size: filter.size });
  if (filter.q) and.push(...prefixClauses(queryWords(filter.q)));
  const where = { $and: and };
  const paged = cursor ? { $and: [...and, order.after(cursor)] } : where;
  const find = CompanyModel.find(paged)
    .select(COMPANY_FIELDS)
    .sort(order.sort)
    .limit(first + 1);
  const count = CompanyModel.countDocuments(where);
  if (order.collation) {
    find.collation(order.collation);
    count.collation(order.collation);
  }
  const [rows, total] = await Promise.all([find.lean<CompanyRow[]>(), count]);
  const page = rows.slice(0, first);
  const owners = await ownerRefs(page.map((row) => String(row.ownerId)));
  const last = page.at(-1);
  return {
    items: page.map((row) => toCompanyDto(row, owners)),
    total,
    nextCursor: rows.length > first && last ? order.cursorOf(last) : null,
  };
}
