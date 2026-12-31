import type { PortCaller } from '../../../core/graphql/context.js';
import type { ContactPage } from '../../../generated/graphql.js';
import { scopeFilter } from '../../../shared/authz/scope.js';
import { afterFilter, decodeCursor, encodeCursor, NAME_COLLATION } from '../../companies/index.js';
import { ContactModel } from '../db/contact.model.js';
import { CONTACT_FIELDS, type ContactRow, toContactDtos } from '../dto/contact.map.js';
import type { ContactsInput } from '../dto/contact.zod.js';
import { contactQueryClauses } from './tokens.js';

const SORT_FIELDS = ['name.family', 'name.given'] as const;

/**
 * contacts(filter): the caller's contacts:read scope AND the filter, by family then given name
 * then id (keyset cursor). archived: false (default) lists active contacts, true archived ones.
 */
export async function listContacts(ctx: PortCaller, input: ContactsInput): Promise<ContactPage> {
  const { filter, first, cursor } = input;
  const scope = await scopeFilter(ctx, 'contacts:read', 'ownerId');
  const and: Record<string, unknown>[] = [scope, { archived: filter.archived }];
  if (filter.ownerId) and.push({ ownerId: filter.ownerId });
  if (filter.lifecycle) and.push({ lifecycle: filter.lifecycle });
  if (filter.companyId) and.push({ companyId: filter.companyId });
  if (filter.tag) and.push({ tags: filter.tag });
  if (filter.q) and.push(...contactQueryClauses(filter.q));
  const after = cursor ? decodeCursor(cursor, SORT_FIELDS.length) : null;
  const paged = after ? [...and, afterFilter(SORT_FIELDS, after.values, after.id)] : and;
  const [rows, total] = await Promise.all([
    ContactModel.find({ $and: paged })
      .select(CONTACT_FIELDS)
      .collation(NAME_COLLATION)
      .sort({ 'name.family': 1, 'name.given': 1, _id: 1 })
      .limit(first + 1)
      .lean<ContactRow[]>(),
    ContactModel.countDocuments({ $and: and }).collation(NAME_COLLATION),
  ]);
  const page = rows.slice(0, first);
  const last = page.at(-1);
  return {
    items: await toContactDtos(ctx, page),
    total,
    nextCursor:
      rows.length > first && last
        ? encodeCursor([last.name.family, last.name.given], String(last._id))
        : null,
  };
}
