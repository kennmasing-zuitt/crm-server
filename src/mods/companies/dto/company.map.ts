import type { Company as CompanyDto } from '../../../generated/graphql.js';
import type { UserRef } from '../../users/index.js';
import type { Company } from '../db/company.model.js';

export type CompanyRow = Company & { _id: unknown; createdAt: Date; updatedAt: Date };

/** Fields a company read needs (never searchTokens or nameNorm). */
export const COMPANY_FIELDS =
  'name domain industry size city province phone ownerId lastActivityAt archived version createdAt updatedAt';

/** The GraphQL Company of a stored row; owner from ownerRefs. */
export function toCompanyDto(row: CompanyRow, owners: ReadonlyMap<string, UserRef>): CompanyDto {
  const ownerId = String(row.ownerId);
  return {
    id: String(row._id),
    name: row.name,
    domain: row.domain ?? null,
    industry: (row.industry ?? null) as CompanyDto['industry'],
    size: (row.size ?? null) as CompanyDto['size'],
    city: row.city ?? null,
    province: row.province ?? null,
    phone: row.phone ?? null,
    owner: owners.get(ownerId) ?? { id: ownerId, name: 'Unknown account' },
    lastActivityAt: row.lastActivityAt ?? null,
    archived: row.archived,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
