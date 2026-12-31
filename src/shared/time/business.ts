import { holidayOn } from './holidays.js';
import { addDays, manilaDate, manilaInstant, weekday } from './manila.js';

/**
 * Business time (plan C "SLA", SYNTHESIS graft 9): Monday to Friday, 09:00-18:00 Asia/Manila,
 * minus Philippine regular holidays and special (non-working) days (holidays.ts). Manila has no
 * daylight saving, so wall-clock minutes are real minutes.
 */
export const BUSINESS_OPEN = '09:00';
export const BUSINESS_CLOSE = '18:00';
const MINUTE_MS = 60_000;
/** Far enough for any SLA; stops a runaway loop on bad input. */
const MAX_DAYS = 3660;

/** True on a Manila calendar date that is a weekday and not a national non-working day. */
export function isBusinessDay(date: string): boolean {
  return weekday(date) <= 5 && holidayOn(date) === null;
}

/** The first business day on or after `date`. */
export function nextBusinessDay(date: string): string {
  let day = date;
  for (let i = 0; i < MAX_DAYS; i += 1) {
    if (isBusinessDay(day)) return day;
    day = addDays(day, 1);
  }
  throw new Error(`No business day within ${MAX_DAYS} days of ${date}.`);
}

const openOf = (date: string) => manilaInstant(date, BUSINESS_OPEN);
const closeOf = (date: string) => manilaInstant(date, BUSINESS_CLOSE);

/** The instant business time next runs from: `at` itself when inside hours. */
function nextOpenInstant(at: Date): Date {
  const date = manilaDate(at);
  if (isBusinessDay(date)) {
    if (at < openOf(date)) return openOf(date);
    if (at < closeOf(date)) return at;
  }
  return openOf(nextBusinessDay(addDays(date, 1)));
}

/**
 * `start` plus `minutes` of business time. Time outside business hours does not count: a ticket
 * opened Friday 17:00 with 240 minutes is due Monday 12:00 (60 on Friday, 180 on Monday). A
 * deadline that lands exactly on closing time stays on that day (18:00), not the next morning.
 */
export function addBusinessMinutes(start: Date, minutes: number): Date {
  if (!Number.isInteger(minutes) || minutes < 0) {
    throw new Error('addBusinessMinutes needs a whole, non-negative number of minutes.');
  }
  let cursor = nextOpenInstant(start);
  let left = minutes;
  for (let i = 0; i < MAX_DAYS; i += 1) {
    const close = closeOf(manilaDate(cursor));
    const available = (close.getTime() - cursor.getTime()) / MINUTE_MS;
    if (left <= available) return new Date(cursor.getTime() + left * MINUTE_MS);
    left -= available;
    cursor = openOf(nextBusinessDay(addDays(manilaDate(cursor), 1)));
  }
  throw new Error(`addBusinessMinutes ran past ${MAX_DAYS} days.`);
}

/**
 * Business minutes from `from` to `to` (negative when `to` is earlier), rounded down. Used for
 * "under 60 business minutes left" (AT_RISK) and for elapsed SLA time.
 */
export function businessMinutesBetween(from: Date, to: Date): number {
  if (to < from) return -businessMinutesBetween(to, from);
  let cursor = nextOpenInstant(from);
  let total = 0;
  for (let i = 0; i < MAX_DAYS && cursor < to; i += 1) {
    const close = closeOf(manilaDate(cursor));
    const end = to < close ? to : close;
    total += end.getTime() - cursor.getTime();
    cursor = openOf(nextBusinessDay(addDays(manilaDate(cursor), 1)));
  }
  return Math.floor(total / MINUTE_MS);
}
