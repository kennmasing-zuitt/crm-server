import { describe, expect, it } from 'vitest';

import type { DateRange } from '../../deals/index.js';
import { deltaPct, roundTo, TREND_METRICS, trends, type TrendPorts } from '../service/trends.js';

type Stats = {
  deals: { wonRevenue: number; created: number; won: number };
  activities: { logged: number };
  tickets: { opened: number; slaDue: number; slaMet: number; csatCount: number; csatSum: number };
};

const zero: Stats = {
  deals: { wonRevenue: 0, created: 0, won: 0 },
  activities: { logged: 0 },
  tickets: { opened: 0, slaDue: 0, slaMet: 0, csatCount: 0, csatSum: 0 },
};

/** Ports that answer `byStart[range.start]` and record every range they were asked for. */
function fakePorts(byStart: Record<string, Stats>) {
  const asked: Array<{ port: string; range: DateRange }> = [];
  const pick = (port: string, range: DateRange) => {
    asked.push({ port, range });
    return byStart[range.start] ?? zero;
  };
  const ports: TrendPorts = {
    deals: { stats: async (range) => pick('deals', range).deals },
    activities: { stats: async (range) => pick('activities', range).activities },
    tickets: { stats: async (range) => pick('tickets', range).tickets },
  };
  return { ports, asked };
}

describe('deltaPct and roundTo', () => {
  it('one decimal, half away from zero, both signs', () => {
    expect(deltaPct(150, 100)).toBe(50);
    expect(deltaPct(50, 100)).toBe(-50);
    expect(deltaPct(1, 3)).toBe(-66.7);
    expect(deltaPct(2, 3)).toBe(-33.3);
    expect(roundTo(-12.25, 1)).toBe(-12.3);
    expect(roundTo(12.25, 1)).toBe(12.3);
  });

  it('null when previous is 0 or null, or current is null', () => {
    expect(deltaPct(5, 0)).toBeNull();
    expect(deltaPct(0, 0)).toBeNull();
    expect(deltaPct(5, null)).toBeNull();
    expect(deltaPct(null, 5)).toBeNull();
    expect(deltaPct(0, 5)).toBe(-100);
  });
});

describe('trends', () => {
  it('MONTH: current month against the previous month, every metric in enum order', async () => {
    const { ports, asked } = fakePorts({
      '2026-12-01': {
        deals: { wonRevenue: 300_000_00, created: 12, won: 3 },
        activities: { logged: 90 },
        tickets: { opened: 20, slaDue: 8, slaMet: 7, csatCount: 4, csatSum: 17 },
      },
      '2026-11-01': {
        deals: { wonRevenue: 200_000_00, created: 0, won: 4 },
        activities: { logged: 60 },
        tickets: { opened: 25, slaDue: 0, slaMet: 0, csatCount: 3, csatSum: 15 },
      },
    });
    const out = await trends({ period: 'MONTH', on: '2026-12-31' }, ports);
    expect(out).toMatchObject({
      period: 'MONTH',
      start: '2026-12-01',
      end: '2026-12-31',
      previousStart: '2026-11-01',
      previousEnd: '2026-11-30',
    });
    expect(out.metrics.map((m) => m.metric)).toEqual(TREND_METRICS);
    const by = Object.fromEntries(out.metrics.map((m) => [m.metric, m]));
    expect(by.WON_REVENUE).toEqual({
      metric: 'WON_REVENUE',
      current: 300_000_00,
      previous: 200_000_00,
      deltaPct: 50,
    });
    // Previous 0: no delta.
    expect(by.DEALS_CREATED).toMatchObject({ current: 12, previous: 0, deltaPct: null });
    expect(by.DEALS_WON).toMatchObject({ current: 3, previous: 4, deltaPct: -25 });
    expect(by.ACTIVITIES_LOGGED).toMatchObject({ current: 90, previous: 60, deltaPct: 50 });
    expect(by.TICKETS_OPENED).toMatchObject({ current: 20, previous: 25, deltaPct: -20 });
    // 7 of 8 met = 87.5 %; no SLA due last month = null, so no delta.
    expect(by.SLA_MET_RATE).toMatchObject({ current: 87.5, previous: null, deltaPct: null });
    // 17 / 4 = 4.25 against 15 / 3 = 5.
    expect(by.CSAT_AVG).toMatchObject({ current: 4.25, previous: 5, deltaPct: -15 });
    // Each port is asked once per range, with exactly those two ranges.
    expect(asked).toHaveLength(6);
    expect(new Set(asked.map((a) => `${a.range.start}..${a.range.end}`))).toEqual(
      new Set(['2026-12-01..2026-12-31', '2026-11-01..2026-11-30']),
    );
  });

  it('rates round to one decimal (SLA) and two decimals (CSAT)', async () => {
    const { ports } = fakePorts({
      '2026-12-28': {
        ...zero,
        tickets: { opened: 3, slaDue: 3, slaMet: 2, csatCount: 3, csatSum: 13 },
      },
    });
    const out = await trends({ period: 'WEEK', on: '2027-01-01' }, ports);
    const by = Object.fromEntries(out.metrics.map((m) => [m.metric, m]));
    expect(by.SLA_MET_RATE?.current).toBe(66.7);
    expect(by.CSAT_AVG?.current).toBe(4.33);
    expect(out).toMatchObject({ previousStart: '2026-12-21', previousEnd: '2026-12-27' });
  });

  it('QUARTER uses Manila calendar quarters', async () => {
    const { ports } = fakePorts({});
    const out = await trends({ period: 'QUARTER', on: '2027-01-01' }, ports);
    expect(out).toMatchObject({
      start: '2027-01-01',
      end: '2027-03-31',
      previousStart: '2026-10-01',
      previousEnd: '2026-12-31',
    });
    expect(out.metrics.every((m) => m.deltaPct === null)).toBe(true);
  });

  it('refuses an impossible date and an unknown period with VALIDATION_ERROR', async () => {
    const { ports } = fakePorts({});
    await expect(trends({ period: 'MONTH', on: '2026-02-30' }, ports)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      extra: { fields: [expect.objectContaining({ path: 'on' })] },
    });
    await expect(trends({ period: 'YEAR' }, ports)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });
});
