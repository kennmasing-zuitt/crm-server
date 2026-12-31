// Asia/Manila is UTC+08:00 with no daylight saving, so a fixed offset is exact (no tz library).
export const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;

const pad = (n: number) => String(n).padStart(2, '0');
const shifted = (instant: Date) => new Date(instant.getTime() + MANILA_OFFSET_MS);

/** Calendar date in Manila of an instant, 'YYYY-MM-DD'. */
export function manilaDate(instant: Date = new Date()): string {
  return shifted(instant).toISOString().slice(0, 10);
}

/** Wall-clock time in Manila of an instant, 'HH:mm'. */
export function manilaTime(instant: Date): string {
  return shifted(instant).toISOString().slice(11, 16);
}

export const manilaYear = (instant: Date = new Date()) => shifted(instant).getUTCFullYear();

/** The instant of a Manila calendar date and wall-clock time: ('2026-12-24', '08:00') = 00:00Z. */
export function manilaInstant(date: string, time = '00:00'): Date {
  return new Date(`${date}T${time}:00.000+08:00`);
}

/** ISO weekday of a calendar date: Monday = 1 ... Sunday = 7. */
export function weekday(date: string): number {
  const day = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

export function addDays(date: string, days: number): string {
  return new Date(new Date(`${date}T00:00:00.000Z`).getTime() + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/** True when 'YYYY-MM-DD' names a real calendar date. */
export function isCalendarDate(date: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

/** Completed years between a birth date and a calendar date (default: today in Manila). */
export function ageYears(birthDate: string, on: string = manilaDate()): number {
  const [by, bm, bd] = birthDate.split('-').map(Number) as [number, number, number];
  const [y, m, d] = on.split('-').map(Number) as [number, number, number];
  const hadBirthday = m > bm || (m === bm && d >= bd);
  return Math.max(0, y - by - (hadBirthday ? 0 : 1));
}

/** 'HH:mm' on a 30-minute boundary. */
export const isHalfHour = (time: string) => /^([01]\d|2[0-3]):(00|30)$/.test(time);

export const hhmm = (hours: number, minutes: number) => `${pad(hours)}:${pad(minutes)}`;
