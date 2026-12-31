import { describe, expect, it } from 'vitest';

import { daysInMonth, inRange, periodOf, previousOf } from '../service/periods.js';

describe('periodOf: calendar periods on Manila dates', () => {
  it('MONTH: first to last day, one month', () => {
    expect(periodOf('MONTH', '2026-12-31')).toEqual({
      start: '2026-12-01',
      end: '2026-12-31',
      months: ['2026-12'],
    });
  });

  it('MONTH: February in a leap year and in a common year', () => {
    expect(periodOf('MONTH', '2028-02-10').end).toBe('2028-02-29');
    expect(periodOf('MONTH', '2027-02-10').end).toBe('2027-02-28');
    expect(daysInMonth(2100, 2)).toBe(28);
  });

  it('QUARTER: three months from the quarter start, for every month of the year', () => {
    const starts = ['01', '01', '01', '04', '04', '04', '07', '07', '07', '10', '10', '10'];
    for (let m = 1; m <= 12; m += 1) {
      const on = `2027-${String(m).padStart(2, '0')}-15`;
      const range = periodOf('QUARTER', on);
      expect(range.start, on).toBe(`2027-${starts[m - 1]}-01`);
      expect(range.months, on).toHaveLength(3);
      expect(inRange(on, range), on).toBe(true);
    }
    expect(periodOf('QUARTER', '2026-11-02')).toEqual({
      start: '2026-10-01',
      end: '2026-12-31',
      months: ['2026-10', '2026-11', '2026-12'],
    });
  });

  it('WEEK: ISO week Monday to Sunday, across a month and a year end', () => {
    // 2026-12-31 is a Thursday.
    expect(periodOf('WEEK', '2026-12-31')).toEqual({
      start: '2026-12-28',
      end: '2027-01-03',
      months: ['2026-12', '2027-01'],
    });
    // A Monday and a Sunday stay in their own week.
    expect(periodOf('WEEK', '2026-12-28').start).toBe('2026-12-28');
    expect(periodOf('WEEK', '2027-01-03').start).toBe('2026-12-28');
    expect(periodOf('WEEK', '2027-01-04').start).toBe('2027-01-04');
  });
});

describe('previousOf: the period of the same kind just before', () => {
  it('WEEK: the seven days before', () => {
    const current = periodOf('WEEK', '2027-01-01');
    expect(previousOf('WEEK', current)).toMatchObject({ start: '2026-12-21', end: '2026-12-27' });
  });

  it('MONTH: the previous calendar month, across a year end', () => {
    const current = periodOf('MONTH', '2027-01-20');
    expect(previousOf('MONTH', current)).toMatchObject({ start: '2026-12-01', end: '2026-12-31' });
    const march = periodOf('MONTH', '2028-03-01');
    expect(previousOf('MONTH', march)).toMatchObject({ start: '2028-02-01', end: '2028-02-29' });
  });

  it('QUARTER: the previous quarter, across a year end', () => {
    const current = periodOf('QUARTER', '2027-02-14');
    expect(previousOf('QUARTER', current)).toMatchObject({
      start: '2026-10-01',
      end: '2026-12-31',
    });
  });
});

describe('inRange', () => {
  const range = { start: '2026-12-01', end: '2026-12-31' };
  it('is inclusive at both ends and false for null', () => {
    expect(inRange('2026-12-01', range)).toBe(true);
    expect(inRange('2026-12-31', range)).toBe(true);
    expect(inRange('2026-11-30', range)).toBe(false);
    expect(inRange('2027-01-01', range)).toBe(false);
    expect(inRange(null, range)).toBe(false);
  });
});
