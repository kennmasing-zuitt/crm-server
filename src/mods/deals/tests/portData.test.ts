import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import { makeCaller } from '../../../test/factories/callers.js';
import { makeDeal } from '../../../test/factories/pipeline.js';
import { useTestDb } from '../../../test/harness.js';
import { addDays, DAY_MS, manilaDate, manilaInstant } from '../../../shared/time/manila.js';
import { dealsPort } from '../index.js';

// DealsPort with data: every caller-scoped method applies deals:read (forecast:read for the
// forecast), and a deal outside scope behaves exactly like an unknown id.
useTestDb();

const oid = (id: string) => new Types.ObjectId(id);

describe('dealsPort with data', () => {
  it('canRead / describe follow the caller scope, in input order', async () => {
    const own = makeCaller(['deals:read'], 'OWN');
    const all = makeCaller(['deals:read'], 'ALL');
    const mine = await makeDeal({ ownerId: oid(own.principal.id), title: 'Mine' });
    const other = await makeDeal({ title: 'Other' });
    expect(await dealsPort.canRead(own.caller, mine.id)).toBe(true);
    expect(await dealsPort.canRead(own.caller, other.id)).toBe(false);
    expect(await dealsPort.canRead(all.caller, other.id)).toBe(true);
    expect(await dealsPort.describe(own.caller, [other.id, mine.id])).toEqual([
      { id: mine.id, title: 'Mine' },
    ]);
    expect(await dealsPort.describe(all.caller, [other.id, 'bad', mine.id, other.id])).toEqual([
      { id: other.id, title: 'Other' },
      { id: mine.id, title: 'Mine' },
      { id: other.id, title: 'Other' },
    ]);
  });

  it('search: title-word prefixes, accents folded, scoped, at most `first`', async () => {
    const own = makeCaller(['deals:read'], 'OWN');
    const ownerId = oid(own.principal.id);
    for (const title of ['Peñafrancia water supply', 'Water tanks, Iloilo', 'Solar panels']) {
      await makeDeal({
        ownerId,
        title,
        searchTokens: title
          .toLowerCase()
          .normalize('NFD')
          .replace(/\p{M}/gu, '')
          .split(/[^a-z0-9]+/)
          .filter(Boolean),
      });
    }
    await makeDeal({
      title: 'Water for someone else',
      searchTokens: ['water', 'for', 'someone', 'else'],
    });
    const hits = await dealsPort.search(own.caller, 'wat', 8);
    expect(hits.map((h) => h.title)).toEqual(['Peñafrancia water supply', 'Water tanks, Iloilo']);
    expect(hits[0]).toMatchObject({ type: 'DEAL', subtitle: null });
    expect((await dealsPort.search(own.caller, 'pena wat', 8)).map((h) => h.title)).toEqual([
      'Peñafrancia water supply',
    ]);
    expect(await dealsPort.search(own.caller, 'wat', 1)).toHaveLength(1);
    expect(await dealsPort.search(own.caller, '.*', 8)).toEqual([]);
  });

  it('staleFor: open deals idle more than 7 days, oldest first; closed and fresh ones left out', async () => {
    const own = makeCaller(['deals:read'], 'OWN');
    const ownerId = oid(own.principal.id);
    const now = Date.now();
    const old = await makeDeal({ ownerId, lastActivityAt: new Date(now - 20 * DAY_MS) });
    const edge = await makeDeal({ ownerId, lastActivityAt: new Date(now - 7 * DAY_MS - 60_000) });
    await makeDeal({ ownerId, lastActivityAt: new Date(now - 7 * DAY_MS + 60_000) });
    await makeDeal({
      ownerId,
      stage: 'WON',
      closedAt: new Date(),
      lastActivityAt: new Date(now - 30 * DAY_MS),
    });
    await makeDeal({ lastActivityAt: new Date(now - 30 * DAY_MS) });
    const stale = await dealsPort.staleFor(own.caller);
    expect(stale.map((d) => d.id)).toEqual([old.id, edge.id]);
    expect(stale.every((d) => d.stale)).toBe(true);
    expect(await dealsPort.staleFor(own.caller, 1)).toHaveLength(1);
  });

  it('followUpsDue: open deals with a follow-up today or earlier (Manila), earliest first', async () => {
    const own = makeCaller(['deals:read'], 'OWN');
    const ownerId = oid(own.principal.id);
    const today = manilaDate(new Date());
    const todayDeal = await makeDeal({ ownerId, followUpOn: today });
    const late = await makeDeal({ ownerId, followUpOn: addDays(today, -3) });
    await makeDeal({ ownerId, followUpOn: addDays(today, 1) });
    await makeDeal({ ownerId, stage: 'LOST', lostReason: 'PRICE', followUpOn: addDays(today, -1) });
    const due = await dealsPort.followUpsDue(own.caller);
    expect(due.map((d) => d.id)).toEqual([late.id, todayDeal.id]);
    expect(due.map((d) => d.nextActivity.state)).toEqual(['OVERDUE', 'TODAY']);
  });

  it('forecastRows: open deals closing in range plus WON closed in range (Manila), never LOST', async () => {
    const all = makeCaller(['forecast:read'], 'ALL');
    const range = { start: '2031-01-01', end: '2031-03-31' };
    const inRange = await makeDeal({
      stage: 'PROPOSAL',
      amount: 1_000_001,
      expectedCloseOn: '2031-03-31',
    });
    await makeDeal({ stage: 'PROPOSAL', expectedCloseOn: '2031-04-01' });
    await makeDeal({ stage: 'LOST', lostReason: 'TIMING', expectedCloseOn: '2031-02-01' });
    // 2031-01-01 00:30 Manila is 2030-12-31 16:30Z: inside the range by the Manila calendar.
    const won = await makeDeal({ stage: 'WON', closedAt: manilaInstant('2031-01-01', '00:30') });
    await makeDeal({ stage: 'WON', closedAt: manilaInstant('2030-12-31', '23:59') });
    const rows = await dealsPort.forecastRows(all.caller, range, 'ALL');
    expect(rows.map((r) => r.id).sort()).toEqual([inRange.id, won.id].sort());
    expect(rows.find((r) => r.id === won.id)).toMatchObject({
      stage: 'WON',
      closedOn: '2031-01-01',
    });
    expect(rows.find((r) => r.id === inRange.id)).toMatchObject({
      amount: 1_000_001,
      expectedCloseOn: '2031-03-31',
      closedOn: null,
    });
    expect(
      await dealsPort.forecastRows(all.caller, { start: '2031-03-01', end: '2031-01-01' }, 'ALL'),
    ).toEqual([]);
  });

  it('forecastRows applies the asked scope and refuses one wider than forecast:read', async () => {
    const own = makeCaller(['forecast:read'], 'OWN');
    const mine = await makeDeal({ ownerId: oid(own.principal.id), expectedCloseOn: '2027-06-15' });
    await makeDeal({ expectedCloseOn: '2027-06-15' });
    const range = { start: '2027-06-01', end: '2027-06-30' };
    expect((await dealsPort.forecastRows(own.caller, range, 'MINE')).map((r) => r.id)).toEqual([
      mine.id,
    ]);
    await expect(dealsPort.forecastRows(own.caller, range, 'TEAM')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(own.events.at(-1)).toMatchObject({ outcome: 'DENIED', reason: 'SCOPE' });
  });

  it('stats: won revenue and count by closedAt, created by createdAt, company-wide', async () => {
    const range = { start: '2027-07-01', end: '2027-07-31' };
    await makeDeal({
      stage: 'WON',
      amount: 500_00,
      closedAt: manilaInstant('2027-07-10', '12:00'),
    });
    await makeDeal({
      stage: 'WON',
      amount: 250_05,
      closedAt: manilaInstant('2027-07-31', '23:00'),
    });
    await makeDeal({ stage: 'WON', amount: 999, closedAt: manilaInstant('2027-08-01', '00:00') });
    expect(await dealsPort.stats(range)).toEqual({ wonRevenue: 750_05, won: 2, created: 0 });
    const today = manilaDate(new Date());
    expect((await dealsPort.stats({ start: today, end: today })).created).toBeGreaterThan(0);
  });
});
