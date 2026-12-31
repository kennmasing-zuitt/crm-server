import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import { makeCaller } from '../../../test/factories/callers.js';
import { makeDeal } from '../../../test/factories/pipeline.js';
import { useTestDb } from '../../../test/harness.js';
import { addDays, DAY_MS, manilaDate, manilaInstant } from '../../../shared/time/manila.js';
import { listDeals } from '../service/read.js';
import { isFollowUpDue, isStale, nextActivityOf, weightedOf } from '../service/rules.js';
import { fold, prefixCondition, tokensOf } from '../service/tokens.js';

useTestDb();

// A fixed instant: 2027-01-04 01:30 Manila (2027-01-03 17:30Z), the CI clock-job shape.
const NOW = manilaInstant('2027-01-04', '01:30');

describe('read-time rules (pure)', () => {
  it('weighted = round(amount × p / 100) half away from zero, integer centavos', () => {
    expect(weightedOf(7_654_325, 'LEAD')).toBe(765_433);
    expect(weightedOf(1_000_001, 'QUALIFIED')).toBe(250_000);
    expect(weightedOf(1_000_003, 'NEGOTIATION')).toBe(750_002);
    expect(weightedOf(3, 'PROPOSAL')).toBe(2);
    expect(weightedOf(123, 'WON')).toBe(123);
    expect(weightedOf(123, 'LOST')).toBe(0);
  });

  it('stale: open and idle strictly more than 7 days', () => {
    const exactly = new Date(NOW.getTime() - 7 * DAY_MS);
    expect(isStale('LEAD', exactly, NOW)).toBe(false);
    expect(isStale('LEAD', new Date(exactly.getTime() - 1), NOW)).toBe(true);
    expect(isStale('WON', new Date(0), NOW)).toBe(false);
    expect(isStale('LOST', new Date(0), NOW)).toBe(false);
  });

  it('follow-up due by the Manila calendar (01:30 Manila is already the next day)', () => {
    expect(isFollowUpDue('LEAD', '2027-01-04', NOW)).toBe(true);
    expect(isFollowUpDue('LEAD', '2027-01-05', NOW)).toBe(false);
    expect(isFollowUpDue('WON', '2027-01-01', NOW)).toBe(false);
    expect(isFollowUpDue('LEAD', null, NOW)).toBe(false);
  });

  it('nextActivity: earliest of open tasks and follow-up; NONE when closed or empty', () => {
    const tasks = [{ dueOn: '2027-01-09' }, { dueOn: '2027-01-06' }];
    expect(nextActivityOf({ stage: 'LEAD', openTasks: tasks }, NOW)).toEqual({
      state: 'FUTURE',
      at: '2027-01-06',
    });
    expect(
      nextActivityOf({ stage: 'LEAD', openTasks: tasks, followUpOn: '2027-01-04' }, NOW),
    ).toEqual({
      state: 'TODAY',
      at: '2027-01-04',
    });
    expect(
      nextActivityOf({ stage: 'PROPOSAL', openTasks: [{ dueOn: '2027-01-03' }] }, NOW),
    ).toEqual({
      state: 'OVERDUE',
      at: '2027-01-03',
    });
    expect(nextActivityOf({ stage: 'WON', openTasks: tasks }, NOW)).toEqual({
      state: 'NONE',
      at: null,
    });
    expect(nextActivityOf({ stage: 'LEAD' }, NOW)).toEqual({ state: 'NONE', at: null });
  });

  it('search tokens fold accents and case; the query is escaped and anchored', () => {
    expect(fold('PEÑAFRANCIA Ñ')).toBe('penafrancia n');
    expect(tokensOf('Peñafrancia water, water & co.')).toEqual(['penafrancia', 'water', 'co']);
    expect(prefixCondition('  ')).toBeNull();
    const cond = prefixCondition('a.b') as { searchTokens: { $all: RegExp[] } };
    expect(cond.searchTokens.$all.map((r) => r.source)).toEqual(['^a', '^b']);
  });
});

describe('deals(filter) paging and filters', () => {
  const own = makeCaller(['deals:read'], 'OWN');
  const ownerId = new Types.ObjectId(own.principal.id);

  it('pages newest stage change first with a cursor, and total counts every page', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      ids.push(
        (await makeDeal({ ownerId, stageChangedAt: new Date(Date.UTC(2026, 11, 1 + i)) })).id,
      );
    }
    const first = await listDeals(own.caller, {}, 2);
    expect(first.total).toBe(5);
    expect(first.items.map((d) => d.id)).toEqual([ids[4], ids[3]]);
    const second = await listDeals(own.caller, {}, 2, first.nextCursor!);
    expect(second.items.map((d) => d.id)).toEqual([ids[2], ids[1]]);
    const last = await listDeals(own.caller, {}, 2, second.nextCursor!);
    expect(last.items.map((d) => d.id)).toEqual([ids[0]]);
    expect(last.nextCursor).toBeNull();
    await expect(listDeals(own.caller, {}, 2, 'garbage')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });

  it('filters by stale, followUpDue, company, contact, owner and stage inside scope', async () => {
    const companyId = new Types.ObjectId();
    const contactId = new Types.ObjectId();
    const now = new Date();
    const today = manilaDate(now);
    const stale = await makeDeal({
      ownerId,
      lastActivityAt: new Date(now.getTime() - 9 * DAY_MS),
      companyId,
    });
    const due = await makeDeal({
      ownerId,
      followUpOn: addDays(today, -1),
      contactIds: [contactId],
    });
    const won = await makeDeal({ ownerId, stage: 'WON', closedAt: now, companyId });
    await makeDeal({ companyId, lastActivityAt: new Date(now.getTime() - 9 * DAY_MS) }); // not mine
    const ids = async (filter: Parameters<typeof listDeals>[1]) =>
      (await listDeals(own.caller, filter, 50)).items.map((d) => d.id).sort();
    expect(await ids({ stale: true })).toEqual([stale.id]);
    expect(await ids({ followUpDue: true })).toEqual([due.id]);
    expect(await ids({ companyId: String(companyId) })).toEqual([stale.id, won.id].sort());
    expect(await ids({ contactId: String(contactId) })).toEqual([due.id]);
    expect(await ids({ stage: 'WON' })).toEqual([won.id]);
    expect(await ids({ companyId: String(companyId), stale: false })).toEqual([won.id]);
    expect(await ids({ ownerId: new Types.ObjectId().toString() })).toEqual([]);
  });
});
