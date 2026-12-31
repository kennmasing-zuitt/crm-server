import mongoose, { Types } from 'mongoose';

import type { CompanyFieldTest, ContactSegmentFilter } from '../../contacts/index.js';
import type { SegmentDeps } from '../service/deps.js';

/**
 * A stand-in for contactsPort's segment methods over the real test database, with the contacts
 * model's semantics (non-archived, sorted by family, given, id). Raw collections: segments may
 * not import the contacts module's models.
 */
export const contacts = () => mongoose.connection.collection('contacts');
export const companies = () => mongoose.connection.collection('companies');

let n = 0;
export async function addContact(fields: Record<string, unknown> = {}) {
  n += 1;
  const _id = new Types.ObjectId();
  await contacts().insertOne({
    _id,
    name: { given: `Given${n}`, family: `Family${String(n).padStart(3, '0')}` },
    email: `contact${n}@example.ph`,
    lifecycle: 'LEAD',
    tags: [],
    archived: false,
    createdAt: new Date(Date.UTC(2026, 5, 1)),
    ...fields,
    // As the contacts model stores it.
    ...(typeof fields.companyId === 'string'
      ? { companyId: new Types.ObjectId(fields.companyId) }
      : {}),
  });
  return String(_id);
}

export async function addCompany(fields: Record<string, unknown> = {}) {
  const _id = new Types.ObjectId();
  await companies().insertOne({
    _id,
    name: `Company ${_id}`,
    nameNorm: `company ${_id}`,
    archived: false,
    ...fields,
  });
  return String(_id);
}

export async function companyIdsWhere(test: CompanyFieldTest): Promise<string[]> {
  const f = test.field;
  const filter =
    test.op === 'IS_EMPTY'
      ? { [f]: { $in: [null, ''] } }
      : test.op === 'NEQ'
        ? { [f]: { $exists: true, $nin: [null, '', ...test.values] } }
        : { [f]: { $in: [...test.values] } };
  const rows = await companies()
    .find({ ...filter, archived: false })
    .project({ _id: 1 })
    .toArray();
  return rows.map((row) => String(row._id));
}

export async function segmentQuery(
  filter: ContactSegmentFilter,
  options: { limit: number; withEmail?: boolean },
) {
  const query = {
    $and: [
      filter,
      { archived: false },
      ...(options.withEmail ? [{ email: { $type: 'string' } }] : []),
    ],
  };
  const total = await contacts().countDocuments(query);
  const ids = options.limit
    ? (
        await contacts()
          .find(query)
          .sort({ 'name.family': 1, 'name.given': 1, _id: 1 })
          .limit(options.limit)
          .project({ _id: 1 })
          .toArray()
      ).map((r) => String(r._id))
    : [];
  return { total, ids };
}

/** Segment deps over the fakes above, a fixed clock and a usage switch. */
export function fakeSegmentDeps(now: Date, used = new Set<string>()): SegmentDeps {
  return {
    contacts: {
      segmentQuery,
      companyIdsWhere,
      describe: async (_ctx, ids) => {
        const rows = await contacts()
          .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } })
          .toArray();
        const byId = new Map(rows.map((r) => [String(r._id), `${r.name.given} ${r.name.family}`]));
        return ids.flatMap((id) => (byId.has(id) ? [{ id, title: byId.get(id)! }] : []));
      },
    },
    users: { refsOf: async (ids) => ids.map((id) => ({ id, name: 'Rafael Mendoza' })) },
    inUse: async (id) => used.has(id),
    now: () => now,
  };
}
