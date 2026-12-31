import mongoose, { Types } from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';

import { makeCompany } from '../../../test/factories/people.js';
import { useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs, type SignedIn } from '../../../test/session.js';
import { CompanyModel } from '../db/company.model.js';

// companies(sort) (DECISIONS 20): same orders and cursor rules as contacts.
const { app } = useTestApp();
let rep: SignedIn;
const LIST = `query ($sort: CompanySort, $cursor: String, $first: Int) {
  companies(sort: $sort, cursor: $cursor, first: $first) { total nextCursor items { id } } }`;
type Page = {
  companies: { total: number; nextCursor: string | null; items: Array<{ id: string }> };
};

const at = (day: number) => new Date(Date.UTC(2026, 11, day, 2));
const PLAN: Array<[number | null, number]> = [
  [4, 3],
  [null, 5],
  [4, 5],
  [1, 2],
  [null, 1],
];
const ids: string[] = [];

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
    expect(res.data!.companies.total).toBe(PLAN.length);
    seen.push(...res.data!.companies.items.map((c) => c.id));
    cursor = res.data!.companies.nextCursor;
  } while (cursor);
  return seen;
}
const expected = (pick: (i: number) => number | null) =>
  ids
    .map((id, i) => ({ id, v: pick(i) }))
    .sort((a, b) => (b.v ?? -1) - (a.v ?? -1) || (a.id < b.id ? 1 : -1))
    .map((r) => r.id);

beforeAll(async () => {
  rep = await signedInAs(app(), 'SALES_REP');
  for (const [last, created] of PLAN) {
    const c = await makeCompany({
      ownerId: new Types.ObjectId(rep.user.id),
      ...(last === null ? {} : { lastActivityAt: at(last) }),
    });
    await mongoose.connection
      .collection('companies')
      .updateOne({ _id: new Types.ObjectId(c.id) }, { $set: { createdAt: at(created) } });
    ids.push(c.id);
  }
  await makeCompany({ lastActivityAt: at(30) });
});

describe('companies(sort)', () => {
  it('LAST_ACTIVITY_DESC and CREATED_DESC page exactly, ties by id, in scope only', async () => {
    expect(await walk('LAST_ACTIVITY_DESC')).toEqual(expected((i) => PLAN[i]![0]));
    expect(await walk('CREATED_DESC')).toEqual(expected((i) => PLAN[i]![1]));
    expect(new Set(await walk('NAME_ASC'))).toEqual(new Set(ids));
  });

  it('a cursor from another order is VALIDATION_ERROR on cursor', async () => {
    const first = await gqlAs<Page>(rep, LIST, { sort: 'CREATED_DESC', first: 2 });
    const res = await gqlAs<Page>(rep, LIST, {
      sort: 'NAME_ASC',
      cursor: first.data!.companies.nextCursor,
    });
    expect(res.code).toBe('VALIDATION_ERROR');
  });

  it('the date orders are served by their index without an in-memory sort', async () => {
    for (const field of ['lastActivityAt', 'createdAt']) {
      const plan = (await CompanyModel.find({ archived: false })
        .sort({ [field]: -1, _id: -1 })
        .limit(3)
        .explain('queryPlanner')) as unknown as { queryPlanner: { winningPlan: unknown } };
      const text = JSON.stringify(plan.queryPlanner.winningPlan);
      expect(text, field).toContain(`archived_1_${field}_-1__id_-1`);
      expect(text, field).not.toContain('"stage":"SORT"');
    }
  });
});
