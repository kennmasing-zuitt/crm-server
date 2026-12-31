import { describe, expect, it } from 'vitest';

import { MAX_CENTAVOS as SCALAR_MAX } from '../../core/graphql/scalars.js';
import { formatPesos, MAX_CENTAVOS, parsePesos, percentOf, sumCentavos } from '../money.js';
import {
  addBusinessMinutes,
  businessMinutesBetween,
  isBusinessDay,
  nextBusinessDay,
} from '../time/business.js';
import { HOLIDAY_YEARS, holidayOn, PH_HOLIDAYS } from '../time/holidays.js';
import { weekday } from '../time/manila.js';

/** A Manila wall-clock instant, written the way a person reads it. */
const at = (local: string) => new Date(`${local}:00+08:00`);
const manila = (d: Date) =>
  new Date(d.getTime() + 8 * 3600_000).toISOString().replace('T', ' ').slice(0, 16);

describe('addBusinessMinutes (Mon-Fri 09:00-18:00 Manila, PH holidays off)', () => {
  it('Friday 17:00 + 4 business hours is Monday 12:00', () => {
    // 2026-11-06 is a Friday; Monday 2026-11-09 is an ordinary working day.
    expect(manila(addBusinessMinutes(at('2026-11-06T17:00'), 240))).toBe('2026-11-09 12:00');
  });

  it('skips a regular holiday: Wednesday 16:00 before Rizal Day lands on Monday 2027-01-04', () => {
    // 30 Dec (Rizal Day), 31 Dec (Last Day of the Year), 1 Jan (New Year) and the weekend.
    expect(manila(addBusinessMinutes(at('2026-12-29T16:00'), 240))).toBe('2027-01-04 11:00');
  });

  it('skips Holy Week 2027 (Maundy Thursday, Good Friday, Black Saturday)', () => {
    expect(manila(addBusinessMinutes(at('2027-03-24T17:30'), 60))).toBe('2027-03-29 09:30');
  });

  it('skips a proclaimed Eid (2026-03-20, Proclamation No. 1189)', () => {
    expect(manila(addBusinessMinutes(at('2026-03-19T18:00'), 30))).toBe('2026-03-23 09:30');
  });

  it('midnight edges: 23:59 and 00:00 both start at the next 09:00', () => {
    expect(manila(addBusinessMinutes(at('2026-11-10T23:59'), 1))).toBe('2026-11-11 09:01');
    expect(manila(addBusinessMinutes(at('2026-11-11T00:00'), 1))).toBe('2026-11-11 09:01');
    // 16:00 UTC is midnight in Manila: the UTC date is the day before, which must not matter.
    expect(manila(addBusinessMinutes(new Date('2026-11-10T16:00:00Z'), 60))).toBe(
      '2026-11-11 10:00',
    );
  });

  it('a deadline on closing time stays that day; zero minutes inside hours is the start', () => {
    expect(manila(addBusinessMinutes(at('2026-11-10T14:00'), 240))).toBe('2026-11-10 18:00');
    expect(manila(addBusinessMinutes(at('2026-11-10T14:00'), 241))).toBe('2026-11-11 09:01');
    expect(manila(addBusinessMinutes(at('2026-11-10T10:15'), 0))).toBe('2026-11-10 10:15');
    expect(manila(addBusinessMinutes(at('2026-11-14T10:15'), 0))).toBe('2026-11-16 09:00');
  });

  it('keeps seconds inside hours and refuses fractional or negative minutes', () => {
    const start = new Date('2026-11-10T02:00:30Z'); // 10:00:30 Manila
    expect(addBusinessMinutes(start, 10).toISOString()).toBe('2026-11-10T02:10:30.000Z');
    expect(() => addBusinessMinutes(start, 1.5)).toThrow(/whole/);
    expect(() => addBusinessMinutes(start, -1)).toThrow(/whole/);
  });
});

describe('businessMinutesBetween', () => {
  it('counts only business time and is the inverse of addBusinessMinutes', () => {
    const from = at('2026-11-06T17:00');
    expect(businessMinutesBetween(from, at('2026-11-09T12:00'))).toBe(240);
    expect(businessMinutesBetween(at('2026-11-09T12:00'), from)).toBe(-240);
    expect(businessMinutesBetween(at('2026-11-07T10:00'), at('2026-11-08T23:00'))).toBe(0);
    for (const minutes of [0, 1, 59, 540, 541, 2000]) {
      const start = at('2026-12-22T15:20');
      expect(
        businessMinutesBetween(start, addBusinessMinutes(start, minutes)),
        String(minutes),
      ).toBe(minutes);
    }
  });
});

describe('the PH holiday calendar', () => {
  it('lists each date once, inside the covered years, all real calendar dates', () => {
    const dates = PH_HOLIDAYS.map((h) => h.date);
    expect(new Set(dates).size).toBe(dates.length);
    for (const date of dates) {
      expect(HOLIDAY_YEARS).toContain(Number(date.slice(0, 4)));
      expect(new Date(`${date}T00:00:00Z`).toISOString().startsWith(date), date).toBe(true);
    }
    expect(PH_HOLIDAYS.filter((h) => h.date.startsWith('2026'))).toHaveLength(20);
    expect(PH_HOLIDAYS.filter((h) => h.date.startsWith('2027'))).toHaveLength(18);
  });

  it('pins the weekdays the proclamations state (a typo in a date fails here)', () => {
    const stated: Record<string, number> = {
      '2026-01-01': 4,
      '2026-04-09': 4,
      '2026-05-01': 5,
      '2026-06-12': 5,
      '2026-08-31': 1,
      '2026-11-30': 1,
      '2026-12-25': 5,
      '2026-12-30': 3,
      '2026-02-17': 2,
      '2026-05-27': 3,
      '2027-01-01': 5,
      '2027-03-25': 4,
      '2027-04-09': 5,
      '2027-08-30': 1,
      '2027-11-30': 2,
      '2027-12-08': 3,
      '2027-12-31': 5,
      '2027-02-06': 6,
      '2027-11-02': 2,
    };
    for (const [date, day] of Object.entries(stated)) expect(weekday(date), date).toBe(day);
  });

  it('the EDSA anniversary (special working day) is a business day; holidays are not', () => {
    expect(holidayOn('2027-02-25')).toBeNull();
    expect(isBusinessDay('2027-02-25')).toBe(true);
    expect(isBusinessDay('2026-12-25')).toBe(false);
    expect(isBusinessDay('2026-11-14')).toBe(false); // Saturday
    expect(nextBusinessDay('2026-12-24')).toBe('2026-12-28');
  });
});

describe('money (integer centavos)', () => {
  it('parses typed peso amounts without float error', () => {
    expect(parsePesos('1,250.50')).toBe(125050);
    expect(parsePesos('₱ 0.1')).toBe(10);
    expect(parsePesos('19.99')).toBe(1999);
    expect(parsePesos('100000000000')).toBe(MAX_CENTAVOS);
    for (const bad of ['', '1.234', '-5', 'abc', '1,25.00', '100000000000.01']) {
      expect(parsePesos(bad), bad).toBeNull();
    }
  });

  it('formats, sums and weights (round per deal, then sum)', () => {
    expect(formatPesos(125050)).toBe('₱1,250.50');
    expect(formatPesos(5)).toBe('₱0.05');
    expect(sumCentavos([1999, 1, 100])).toBe(2100);
    expect(() => sumCentavos([10.5])).toThrow(/whole centavos/);
    expect(percentOf(333, 25)).toBe(83); // 83.25
    expect(percentOf(150, 25)).toBe(38); // 37.5 rounds half up
    expect([333, 333, 333].map((v) => percentOf(v, 50)).reduce((a, b) => a + b)).toBe(501);
  });

  it('the bound matches the GraphQL Centavos scalar', () => {
    expect(MAX_CENTAVOS).toBe(SCALAR_MAX);
  });
});
