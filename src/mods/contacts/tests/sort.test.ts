import mongoose, { Types } from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';

import { useTestApp } from '../../../test/harness.js';
import { gqlAs, type SignedIn } from '../../../test/session.js';
import { ContactModel } from '../db/contact.model.js';
import { contactOf, makeCast } from './people.js';

// contacts(sort) (DECISIONS 20): every order ends on _id, pages join with no gap or repeat,
// scope still applies, and a cursor only works with the order it came from.
const { app } = useTestApp();
let rep: SignedIn;
const LIST = `query ($sort: ContactSort, $cursor: String, $first: Int) {
  contacts(sort: $sort, cursor: $cursor, first: $first) { total nextCursor items { id } } }`;
type Page = {
  contacts: { total: number; nextCursor: string | null; items: Array<{ id: string }> };
};

const at = (day: number) => new Date(Date.UTC(2026, 11, day, 2));
// [lastActivityAt day | null, createdAt day] per contact; two ties on each date on purpose.
const PLAN: Array<[number | null, number]> = [
  [3, 10],
  [1, 12],
  [null, 11],
  [2, 12],
  [2, 9],
  [null, 8],
  [5, 7],
];
let ids: string[] = [];

/** Every page of one order, 2 at a time. */
async function walk(sort: string) {
  const seen: string[] = [];
  let cursor: string | null = null;
  do {
    const res: Awaited<ReturnType<typeof gqlAs<Page>>> = await gqlAs<Page>(rep, LIST, {
      sort,
      cursor,
      first: 2,
    });
    expect(res.errors).toEqual([]);
    expect(res.data!.contacts.total).toBe(PLAN.length);
    seen.push(...res.data!.contacts.items.map((c) => c.id));
    cursor = res.data!.contacts.nextCursor;
  } while (cursor);
  return seen;
}

/** Ids ordered by a date descending (null last), then id descending. */
const expected = (pick: (i: number) => number | null) =>
  ids
    .map((id, i) => ({ id, v: pick(i) }))
    .sort((a, b) => (b.v ?? -1) - (a.v ?? -1) || (a.id < b.id ? 1 : -1))
    .map((r) => r.id);

beforeAll(async () => {
  const cast = await makeCast(app());
  rep = cast.rep;
  ids = [];
  for (const [last, created] of PLAN) {
    const c = await contactOf(rep.user.id, last === null ? {} : { lastActivityAt: at(last) });
    await mongoose.connection
      .collection('contacts')
      .updateOne({ _id: new Types.ObjectId(c.id) }, { $set: { createdAt: at(created) } });
    ids.push(c.id);
  }
  // Someone else's contacts, most recent of all: never in the rep's list.
  await contactOf(cast.rep2.user.id, { lastActivityAt: at(20) });
  await contactOf(new Types.ObjectId().toString(), { lastActivityAt: at(21) });
});

describe('contacts(sort)', () => {
  it('LAST_ACTIVITY_DESC: most recent first, no activity last, ties by id; pages join exactly', async () => {
    expect(await walk('LAST_ACTIVITY_DESC')).toEqual(expected((i) => PLAN[i]![0]));
  });

  it('CREATED_DESC: newest first, ties by id', async () => {
    expect(await walk('CREATED_DESC')).toEqual(expected((i) => PLAN[i]![1]));
  });

  it('NAME_ASC is the default and still pages', async () => {
    const all = await walk('NAME_ASC');
    expect(new Set(all)).toEqual(new Set(ids));
    const plain = await gqlAs<Page>(rep, LIST, { first: 50 });
    expect(plain.data!.contacts.items.map((c) => c.id)).toEqual(all);
  });

  it('a cursor from another order is VALIDATION_ERROR on cursor', async () => {
    const first = await gqlAs<Page>(rep, LIST, { sort: 'LAST_ACTIVITY_DESC', first: 2 });
    const cursor = first.data!.contacts.nextCursor;
    for (const sort of ['NAME_ASC', 'CREATED_DESC']) {
      const res = await gqlAs<Page>(rep, LIST, { sort, cursor, first: 2 });
      expect(res.code, sort).toBe('VALIDATION_ERROR');
      expect(res.errors[0]!.extensions.fields).toEqual([
        { path: 'cursor', rule: 'invalid', message: 'Not a valid value.' },
      ]);
    }
  });

  it('the date orders are served by their index without an in-memory sort', async () => {
    for (const field of ['lastActivityAt', 'createdAt']) {
      const plan = (await ContactModel.find({ archived: false })
        .sort({ [field]: -1, _id: -1 })
        .limit(3)
        .explain('queryPlanner')) as unknown as { queryPlanner: { winningPlan: unknown } };
      const text = JSON.stringify(plan.queryPlanner.winningPlan);
      expect(text, field).toContain(`archived_1_${field}_-1__id_-1`);
      expect(text, field).not.toContain('"stage":"SORT"');
    }
  });
});
