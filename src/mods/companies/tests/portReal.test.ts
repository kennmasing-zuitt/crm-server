import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';

import { makeCaller, makeTimelineEntry, unknownId } from '../../../test/factories/callers.js';
import { useTestDb } from '../../../test/harness.js';
import { CompanyModel } from '../db/company.model.js';
import { companiesPort } from '../index.js';
import { companyOf } from './docs.js';

useTestDb();

describe('companiesPort', () => {
  it('canRead and describe follow the caller scope, archived included, input order kept', async () => {
    const own = makeCaller(['companies:read'], 'OWN');
    const mine = await companyOf(own.principal.id, { name: 'Dagitab Electronics', archived: true });
    const theirs = await companyOf(unknownId(), { name: 'Lunas Pharmacy' });
    expect(await companiesPort.canRead(own.caller, mine.id)).toBe(true);
    expect(await companiesPort.canRead(own.caller, theirs.id)).toBe(false);
    const all = makeCaller(['companies:read']).caller;
    expect(await companiesPort.describe(all, [theirs.id, 'bad', mine.id])).toEqual([
      { id: theirs.id, title: 'Lunas Pharmacy' },
      { id: mine.id, title: 'Dagitab Electronics' },
    ]);
    expect(await companiesPort.describe(own.caller, [theirs.id, mine.id])).toEqual([
      { id: mine.id, title: 'Dagitab Electronics' },
    ]);
  });

  it('search: name words and domain prefixes, folded accents, at most first, never archived', async () => {
    const { caller } = makeCaller(['companies:read']);
    const pena = await companyOf(unknownId(), {
      name: 'Peña Hardware',
      domain: 'penahw.ph',
      city: 'Lipa',
    });
    await companyOf(unknownId(), { name: 'Peña Closed', archived: true });
    expect((await companiesPort.search(caller, 'pena', 8)).map((h) => h.id)).toEqual([pena.id]);
    expect(await companiesPort.search(caller, 'hard', 8)).toEqual([
      { type: 'COMPANY', id: pena.id, title: 'Peña Hardware', subtitle: 'Lipa' },
    ]);
    expect((await companiesPort.search(caller, 'penahw.p', 8)).map((h) => h.id)).toEqual([pena.id]);
    for (let i = 0; i < 4; i += 1) await companyOf(unknownId(), { name: `Gabay Services ${i}` });
    expect(await companiesPort.search(caller, 'gabay', 3)).toHaveLength(3);
  });

  it('idsWhere: EQ, IN, NEQ (set and different) and IS_EMPTY over non-archived companies', async () => {
    const bpo = await companyOf(unknownId(), { industry: 'BPO', size: 'S_1_10' });
    const fin = await companyOf(unknownId(), { industry: 'FINANCE', size: 'S_1_10' });
    const none = await companyOf(unknownId(), { industry: undefined, size: 'S_1_10' });
    await companyOf(unknownId(), { industry: 'BPO', size: 'S_1_10', archived: true });
    const ids = async (test: Parameters<typeof companiesPort.idsWhere>[0]) =>
      (await companiesPort.idsWhere(test))
        .filter((id) => [bpo.id, fin.id, none.id].includes(id))
        .sort();
    expect(await ids({ field: 'industry', op: 'EQ', values: ['BPO'] })).toEqual([bpo.id]);
    expect(await ids({ field: 'industry', op: 'IN', values: ['BPO', 'FINANCE'] })).toEqual(
      [bpo.id, fin.id].sort(),
    );
    expect(await ids({ field: 'industry', op: 'NEQ', values: ['BPO'] })).toEqual([fin.id]);
    expect(await ids({ field: 'industry', op: 'IS_EMPTY', values: [] })).toEqual([none.id]);
  });

  it('onTimeline: a customer touch moves lastActivityAt forward only', async () => {
    const company = await companyOf(unknownId());
    const ref = { type: 'COMPANY' as const, id: company.id, title: 'x' };
    const at = new Date(Date.UTC(2026, 11, 29, 3));
    const run = async (kind: string, when: Date) => {
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(() =>
          companiesPort.onTimeline(makeTimelineEntry({ kind, refs: [ref], at: when }), { session }),
        );
      } finally {
        await session.endSession();
      }
    };
    await run('TICKET_REPLIED', at);
    await run('EMAIL_LOGGED', new Date(at.getTime() - 60_000));
    await run('DEAL_UPDATED', new Date(at.getTime() + 60_000));
    const row = await CompanyModel.findById(company.id).lean();
    expect(row?.lastActivityAt).toEqual(at);
    expect(row?.version).toBe(1);
  });
});
