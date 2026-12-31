import type { PortCaller } from '../../../core/graphql/context.js';
import type { Contact as ContactDto } from '../../../generated/graphql.js';
import { toPersonName } from '../../../shared/person/name.js';
import { companiesPort, ownerRefs } from '../../companies/index.js';
import { maskContactFields } from '../../roles/index.js';
import type { Contact } from '../db/contact.model.js';

export type ContactRow = Contact & { _id: unknown; createdAt: Date; updatedAt: Date };

/** Fields a contact read needs (never searchTokens). */
export const CONTACT_FIELDS =
  'name email phone jobTitle companyId ownerId lifecycle source birthDate gender city province ' +
  'country tags lastActivityAt archived version createdAt updatedAt';

/**
 * GraphQL Contacts for rows the caller may read (scope already applied). Owners in one query,
 * company titles through companiesPort.describe (the caller's companies:read scope: a company it
 * cannot read gives company = null). maskContactFields is merged LAST (DECISIONS 13).
 */
export async function toContactDtos(caller: PortCaller, rows: readonly ContactRow[]) {
  const owners = await ownerRefs(rows.map((row) => String(row.ownerId)));
  const companyIds = [
    ...new Set(rows.flatMap((row) => (row.companyId ? [String(row.companyId)] : []))),
  ];
  const titles = new Map(
    (await companiesPort.describe(caller, companyIds)).map((hit) => [hit.id, hit.title]),
  );
  return rows.map((row): ContactDto => {
    const ownerId = String(row.ownerId);
    const companyId = row.companyId ? String(row.companyId) : null;
    const title = companyId ? titles.get(companyId) : undefined;
    const dto: ContactDto = {
      id: String(row._id),
      name: toPersonName(row.name),
      email: row.email ?? null,
      phone: row.phone ?? null,
      jobTitle: row.jobTitle ?? null,
      companyId,
      company: companyId && title !== undefined ? { type: 'COMPANY', id: companyId, title } : null,
      owner: owners.get(ownerId) ?? { id: ownerId, name: 'Unknown account' },
      lifecycle: row.lifecycle as ContactDto['lifecycle'],
      source: (row.source ?? null) as ContactDto['source'],
      birthDate: row.birthDate ?? null,
      gender: (row.gender ?? null) as ContactDto['gender'],
      city: row.city ?? null,
      province: row.province ?? null,
      country: row.country,
      tags: [...row.tags],
      masked: false,
      lastActivityAt: row.lastActivityAt ?? null,
      archived: row.archived,
      version: row.version,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
    return { ...dto, ...maskContactFields(caller, row) };
  });
}

export async function toContactDto(caller: PortCaller, row: ContactRow): Promise<ContactDto> {
  const [dto] = await toContactDtos(caller, [row]);
  return dto!;
}
