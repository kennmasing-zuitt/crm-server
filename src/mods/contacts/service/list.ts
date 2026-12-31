import type { PortCaller } from '../../../core/graphql/context.js';
import type { ContactPage } from '../../../generated/graphql.js';
import { scopeFilter } from '../../../shared/authz/scope.js';
import { listOrder } from '../../companies/index.js';
import { ContactModel } from '../db/contact.model.js';
import { CONTACT_FIELDS, type ContactRow, toContactDtos } from '../dto/contact.map.js';
import type { ContactsInput } from '../dto/contact.zod.js';
import { contactQueryClauses } from './tokens.js';

/**
 * contacts(filter, sort): the caller's contacts:read scope AND the filter, in `sort` order
 * (default family then given name) with _id as the tiebreak (keyset cursor). archived: false
 * (default) lists active contacts, true archived ones.
 */
export async function listContacts(ctx: PortCaller, input: ContactsInput): Promise<ContactPage> {
  const { filter, first, cursor } = input;
  const order = listOrder<ContactRow>(input.sort, ['name.family', 'name.given'], (row) => [
    row.name.family,
    row.name.given,
  ]);
  const scope = await scopeFilter(ctx, 'contacts:read', 'ownerId');
  const and: Record<string, unknown>[] = [scope, { archived: filter.archived }];
  if (filter.ownerId) and.push({ ownerId: filter.ownerId });
  if (filter.lifecycle) and.push({ lifecycle: filter.lifecycle });
  if (filter.companyId) and.push({ companyId: filter.companyId });
  if (filter.tag) and.push({ tags: filter.tag });
  if (filter.q) and.push(...contactQueryClauses(filter.q));
  const paged = cursor ? [...and, order.after(cursor)] : and;
  const find = ContactModel.find({ $and: paged })
    .select(CONTACT_FIELDS)
    .sort(order.sort)
    .limit(first + 1);
  const count = ContactModel.countDocuments({ $and: and });
  if (order.collation) {
    find.collation(order.collation);
    count.collation(order.collation);
  }
  const [rows, total] = await Promise.all([find.lean<ContactRow[]>(), count]);
  const page = rows.slice(0, first);
  const last = page.at(-1);
  return {
    items: await toContactDtos(ctx, page),
    total,
    nextCursor: rows.length > first && last ? order.cursorOf(last) : null,
  };
}
