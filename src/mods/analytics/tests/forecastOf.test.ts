import { describe, expect, it } from 'vitest';

import type { ForecastRow } from '../../deals/index.js';
import { forecastOf, weightOf } from '../service/forecastOf.js';
import { periodOf } from '../service/periods.js';

let n = 0;
const row = (over: Partial<ForecastRow>): ForecastRow => {
  n += 1;
  return {
    id: `deal-${n}`,
    amount: 100_000_00,
    stage: 'LEAD',
    expectedCloseOn: '2026-12-15',
    closedOn: null,
    ...over,
  };
};

const december = periodOf('MONTH', '2026-12-10');
const q4 = periodOf('QUARTER', '2026-12-10');

describe('weightOf: round(amount × p / 100) per deal, half away from zero', () => {
  it('uses 10 / 25 / 50 / 75 for the open stages', () => {
    expect(weightOf({ amount: 1000, stage: 'LEAD' })).toBe(100);
    expect(weightOf({ amount: 1000, stage: 'QUALIFIED' })).toBe(250);
    expect(weightOf({ amount: 1000, stage: 'PROPOSAL' })).toBe(500);
    expect(weightOf({ amount: 1000, stage: 'NEGOTIATION' })).toBe(750);
  });

  it('rounds each deal before summing (.5 rounds up)', () => {
    expect(weightOf({ amount: 5, stage: 'LEAD' })).toBe(1); // 0.5
    expect(weightOf({ amount: 3, stage: 'QUALIFIED' })).toBe(1); // 0.75
    expect(weightOf({ amount: 1, stage: 'QUALIFIED' })).toBe(0); // 0.25
    expect(weightOf({ amount: 2, stage: 'QUALIFIED' })).toBe(1); // 0.5
    expect(weightOf({ amount: 7, stage: 'NEGOTIATION' })).toBe(5); // 5.25
  });

  it('stays exact at the largest amount', () => {
    expect(weightOf({ amount: 10_000_000_000_000, stage: 'NEGOTIATION' })).toBe(7_500_000_000_000);
    expect(weightOf({ amount: 9_999_999_999_999, stage: 'NEGOTIATION' })).toBe(7_499_999_999_999);
  });
});

describe('forecastOf', () => {
  it('per-deal rounding differs from rounding the sum: the per-deal total is reported', () => {
    // Three LEAD deals of 5 centavos: 0.5 each rounds to 1, so 3 (the sum 1.5 would round to 2).
    const rows = [1, 2, 3].map(() => row({ amount: 5, stage: 'LEAD' }));
    const out = forecastOf(rows, december);
    expect(out.weighted).toBe(3);
    expect(out.openTotal).toBe(15);
    expect(out.byStage[0]).toEqual({
      stage: 'LEAD',
      probability: 10,
      count: 3,
      total: 15,
      weighted: 3,
    });
  });

  it('byStage lists the four open stages in order, zero rows included', () => {
    const out = forecastOf([row({ stage: 'PROPOSAL', amount: 200 })], december);
    expect(out.byStage.map((s) => s.stage)).toEqual([
      'LEAD',
      'QUALIFIED',
      'PROPOSAL',
      'NEGOTIATION',
    ]);
    expect(out.byStage.map((s) => s.count)).toEqual([0, 0, 1, 0]);
    expect(out.byStage[2]?.weighted).toBe(100);
  });

  it('won = Σ amount of WON deals closed in the period; open totals exclude them', () => {
    const rows = [
      row({ stage: 'WON', amount: 123_456, expectedCloseOn: '2026-11-30', closedOn: '2026-12-01' }),
      row({ stage: 'WON', amount: 1, expectedCloseOn: null, closedOn: '2026-12-31' }),
      row({ stage: 'NEGOTIATION', amount: 1000 }),
    ];
    const out = forecastOf(rows, december);
    expect(out.won).toBe(123_457);
    expect(out.openTotal).toBe(1000);
    expect(out.weighted).toBe(750);
  });

  it('ignores LOST deals, open deals outside the period, undated deals and WON outside', () => {
    const rows = [
      row({ stage: 'LOST', amount: 999, closedOn: '2026-12-10' }),
      row({ stage: 'LEAD', amount: 999, expectedCloseOn: '2027-01-01' }),
      row({ stage: 'LEAD', amount: 999, expectedCloseOn: '2026-11-30' }),
      row({ stage: 'QUALIFIED', amount: 999, expectedCloseOn: null }),
      row({ stage: 'WON', amount: 999, closedOn: '2026-11-30' }),
      row({ stage: 'WON', amount: 999, closedOn: null }),
    ];
    const out = forecastOf(rows, december);
    expect(out.weighted).toBe(0);
    expect(out.won).toBe(0);
    expect(out.openTotal).toBe(0);
    expect(out.byStage.every((s) => s.count === 0)).toBe(true);
  });

  it('counts a deal once even when the port returns it twice', () => {
    const one = row({ stage: 'NEGOTIATION', amount: 400 });
    expect(forecastOf([one, one], december).weighted).toBe(300);
  });

  it('byMonth: one row per month of a quarter; open by expectedCloseOn, won by closedOn', () => {
    const rows = [
      row({ stage: 'LEAD', amount: 1000, expectedCloseOn: '2026-10-31' }),
      row({ stage: 'PROPOSAL', amount: 1000, expectedCloseOn: '2026-12-01' }),
      row({ stage: 'NEGOTIATION', amount: 1000, expectedCloseOn: '2026-12-31' }),
      row({ stage: 'WON', amount: 777, expectedCloseOn: '2026-12-20', closedOn: '2026-11-05' }),
    ];
    const out = forecastOf(rows, q4);
    expect(out.byMonth).toEqual([
      { month: '2026-10', weighted: 100, won: 0, openTotal: 1000 },
      { month: '2026-11', weighted: 0, won: 777, openTotal: 0 },
      { month: '2026-12', weighted: 1250, won: 0, openTotal: 2000 },
    ]);
    expect(out.weighted).toBe(1350);
    // The months add up to the totals.
    const sum = (key: 'weighted' | 'won' | 'openTotal') =>
      out.byMonth.reduce((total, month) => total + month[key], 0);
    expect([sum('weighted'), sum('won'), sum('openTotal')]).toEqual([
      out.weighted,
      out.won,
      out.openTotal,
    ]);
  });

  it('every figure is a whole number of centavos', () => {
    const rows = Array.from({ length: 40 }, (_, i) =>
      row({
        stage: (['LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION'] as const)[i % 4],
        amount: 1_234_567 + i * 37,
        expectedCloseOn: `2026-12-${String((i % 28) + 1).padStart(2, '0')}`,
      }),
    );
    const out = forecastOf(rows, december);
    const figures = [out.weighted, out.won, out.openTotal, ...out.byStage.map((s) => s.weighted)];
    expect(figures.every(Number.isSafeInteger)).toBe(true);
    expect(out.weighted).toBe(rows.reduce((total, r) => total + weightOf(r), 0));
  });

  it('an empty period is all zeros, with every stage and month present', () => {
    const out = forecastOf([], q4);
    expect(out).toMatchObject({ weighted: 0, won: 0, openTotal: 0 });
    expect(out.byStage).toHaveLength(4);
    expect(out.byMonth.map((m) => m.month)).toEqual(['2026-10', '2026-11', '2026-12']);
  });
});
