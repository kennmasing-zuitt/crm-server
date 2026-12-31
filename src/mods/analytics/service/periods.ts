import { addDays, weekday } from '../../../shared/time/manila.js';
import type { DateRange } from '../../deals/index.js';

/** Calendar periods on Manila dates ('YYYY-MM-DD'). Pure: the caller supplies `on`. */
export type CalendarPeriod = 'WEEK' | 'MONTH' | 'QUARTER';

export interface PeriodRange extends DateRange {
  /** Every calendar month the range touches, 'YYYY-MM', in order. */
  months: string[];
}

const pad = (n: number) => String(n).padStart(2, '0');

const parts = (date: string) => {
  const [y, m] = date.split('-').map(Number) as [number, number];
  return { y, m };
};

/** Last day of a month, 1-based month: (2028, 2) -> 29. */
export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** The month `offset` months away from (y, m): (2026, 12, 1) -> (2027, 1). */
function shiftMonth(y: number, m: number, offset: number) {
  const index = y * 12 + (m - 1) + offset;
  return { y: Math.floor(index / 12), m: (index % 12) + 1 };
}

/** The `count` months starting at (y, m) as one range. */
function monthSpan(y: number, m: number, count: number): PeriodRange {
  const months = Array.from({ length: count }, (_, i) => {
    const at = shiftMonth(y, m, i);
    return `${at.y}-${pad(at.m)}`;
  });
  const last = shiftMonth(y, m, count - 1);
  return {
    start: `${y}-${pad(m)}-01`,
    end: `${last.y}-${pad(last.m)}-${pad(daysInMonth(last.y, last.m))}`,
    months,
  };
}

/** The calendar period that contains `on`. WEEK is the ISO week, Monday to Sunday. */
export function periodOf(period: CalendarPeriod, on: string): PeriodRange {
  if (period === 'WEEK') {
    const start = addDays(on, 1 - weekday(on));
    const end = addDays(start, 6);
    const months = [start.slice(0, 7), end.slice(0, 7)];
    return { start, end, months: [...new Set(months)] };
  }
  const { y, m } = parts(on);
  if (period === 'MONTH') return monthSpan(y, m, 1);
  return monthSpan(y, m - ((m - 1) % 3), 3);
}

/** The period of the same kind just before `current` (previous week, month or quarter). */
export function previousOf(period: CalendarPeriod, current: DateRange): PeriodRange {
  return periodOf(period, addDays(current.start, -1));
}

/** True when `date` lies in the inclusive range. 'YYYY-MM-DD' compares as text. */
export const inRange = (date: string | null | undefined, range: DateRange) =>
  typeof date === 'string' && date >= range.start && date <= range.end;
