import { isValidObjectId } from 'mongoose';

import type { PortCaller } from '../../../core/graphql/context.js';
import type { SearchHit, TimelineEntry, WriteOptions } from '../../../core/ports.js';
import { ownerInScope, scopeFilter } from '../../../shared/authz/scope.js';
import { displayName } from '../../../shared/person/name.js';
import { companiesPort, CUSTOMER_TOUCH_KINDS, NAME_COLLATION } from '../../companies/index.js';
import { maskContactFields } from '../../roles/index.js';
import type { ContactEmail } from '../contacts.port.js';
import { ContactModel } from '../db/contact.model.js';
import { contactQueryClauses } from './tokens.js';

const KEY = 'contacts:read';
const MAX_IDS = 200;
const validIds = (ids: readonly string[]) =>
  [...new Set(ids)].filter((id) => isValidObjectId(id)).slice(0, MAX_IDS);

/** canRead: exists (archived included) and inside the caller's contacts:read scope. */
export async function canRead(ctx: PortCaller, id: string): Promise<boolean> {
  if (!ctx.scopes.has(KEY) || !isValidObjectId(id)) return false;
  const row = await ContactModel.findById(id).select('ownerId').lean();
  return row !== null && ownerInScope(ctx, KEY, String(row.ownerId));
}

/** describe: {id, title = display name} for readable ids, in input order. */
export async function describe(ctx: PortCaller, ids: readonly string[]) {
  const valid = validIds(ids);
  if (!ctx.scopes.has(KEY) || !valid.length) return [];
  const scope = await scopeFilter(ctx, KEY, 'ownerId');
  const rows = await ContactModel.find({ $and: [scope, { _id: { $in: valid } }] })
    .select('name')
    .lean();
  const titles = new Map(rows.map((row) => [String(row._id), displayName(row.name)]));
  return valid.flatMap((id) => {
    const title = titles.get(id);
    return title === undefined ? [] : [{ id, title }];
  });
}

/**
 * search: non-archived contacts in scope whose name, email or phone starts with q. Subtitle =
 * the company name when the caller can read it, else the email as maskContactFields returns it.
 */
export async function search(ctx: PortCaller, q: string, first: number): Promise<SearchHit[]> {
  if (!ctx.scopes.has(KEY)) return [];
  const clauses = contactQueryClauses(q);
  if (!clauses.length) return [];
  const scope = await scopeFilter(ctx, KEY, 'ownerId');
  const rows = await ContactModel.find({ $and: [scope, { archived: false }, ...clauses] })
    .select('name email phone birthDate companyId')
    .collation(NAME_COLLATION)
    .sort({ 'name.family': 1, 'name.given': 1, _id: 1 })
    .limit(Math.min(Math.max(first, 0), 8))
    .lean();
  const companyIds = rows.flatMap((row) => (row.companyId ? [String(row.companyId)] : []));
  const titles = new Map(
    (await companiesPort.describe(ctx, companyIds)).map((hit) => [hit.id, hit.title]),
  );
  return rows.map((row) => {
    const company = row.companyId ? titles.get(String(row.companyId)) : undefined;
    return {
      type: 'CONTACT',
      id: String(row._id),
      title: displayName(row.name),
      subtitle: company ?? maskContactFields(ctx, row).email,
    };
  });
}

/** emailsFor: non-archived contacts with an email, in input order (not caller-scoped). */
export async function emailsFor(ids: readonly string[]): Promise<ContactEmail[]> {
  const valid = [...new Set(ids)].filter((id) => isValidObjectId(id));
  if (!valid.length) return [];
  const rows = await ContactModel.find({
    _id: { $in: valid },
    archived: false,
    email: { $type: 'string' },
  })
    .select('name email')
    .lean();
  const byId = new Map(rows.map((row) => [String(row._id), row]));
  return valid.flatMap((id) => {
    const row = byId.get(id);
    return row?.email ? [{ contactId: id, email: row.email, name: displayName(row.name) }] : [];
  });
}

/** companyIdOf: the contact's companyId (not caller-scoped); null when unknown or none. */
export async function companyIdOf(id: string): Promise<string | null> {
  if (!isValidObjectId(id)) return null;
  const row = await ContactModel.findById(id).select('companyId').lean();
  return row?.companyId ? String(row.companyId) : null;
}

/** onTimeline: a customer touch moves lastActivityAt forward on every linked contact. */
export async function onTimeline(entry: TimelineEntry, { session }: WriteOptions): Promise<void> {
  if (!CUSTOMER_TOUCH_KINDS.has(entry.kind)) return;
  const ids = validIds(entry.refs.filter((r) => r.type === 'CONTACT').map((r) => r.id));
  if (!ids.length) return;
  await ContactModel.updateMany(
    {
      _id: { $in: ids },
      $or: [
        { lastActivityAt: { $exists: false } },
        { lastActivityAt: null },
        { lastActivityAt: { $lt: entry.at } },
      ],
    },
    { $set: { lastActivityAt: entry.at } },
    { session, timestamps: false },
  );
}
