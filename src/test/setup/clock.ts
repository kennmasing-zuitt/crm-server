import { afterAll, beforeEach, vi } from 'vitest';

/**
 * CI `clock` job (LESSONS rules 17-18): the whole server suite runs with Date shifted to a chosen
 * instant, still moving at real speed (timers, Mongo and TOTP steps behave normally). Off unless
 * CRM_FAKE_NOW is set:
 *   CRM_FAKE_NOW=17:30Z              next 17:30 UTC (01:30 Manila, the next calendar day)
 *   CRM_FAKE_NOW=saturday@03:00Z     next Saturday (Manila) at 03:00 UTC (11:00 Manila)
 *   CRM_FAKE_NOW=2027-01-02T03:00Z   an exact instant
 * Relative forms always land in the future, so MongoDB's TTL monitor (real clock) never removes
 * sessions or tokens a test has just written.
 */
const DAY = 86_400_000;

export function resolveFakeNow(spec: string, real = Date.now()): number {
  const time = /^(?:(saturday)@)?(\d{2}):(\d{2})Z$/i.exec(spec.trim());
  if (!time) {
    const exact = Date.parse(spec);
    if (Number.isNaN(exact)) throw new Error(`CRM_FAKE_NOW: cannot read "${spec}".`);
    return exact;
  }
  const [, saturday, hh, mm] = time;
  const today = new Date(real);
  let at = Date.UTC(
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate(),
    Number(hh),
    Number(mm),
  );
  if (at <= real) at += DAY;
  if (saturday) {
    // Saturday on the Manila calendar (UTC+8, no DST).
    while (new Date(at + 8 * 3_600_000).getUTCDay() !== 6) at += DAY;
  }
  return at;
}

const spec = process.env.CRM_FAKE_NOW;
if (spec) {
  const target = resolveFakeNow(spec);
  const offset = target - Date.now();
  process.env.CRM_FAKE_NOW_AT = new Date(target).toISOString();
  const RealDate = Date;
  const shifted = () => RealDate.now() + offset;
  // A Date subclass, not fake timers: tests that install their own fake clock still can, and
  // restoring real timers brings back this shifted Date.
  // Named `Date` (the property key names the class): mongoose tells schema types by name.
  const ShiftedDate = {
    Date: class extends RealDate {
      constructor(...args: unknown[]) {
        if (args.length === 0) super(shifted());
        else super(...(args as [string]));
      }
      static override now() {
        return shifted();
      }
    },
  }.Date;
  const install = () => {
    globalThis.Date = ShiftedDate as DateConstructor;
  };
  install();
  beforeEach(() => {
    if (!vi.isFakeTimers()) install();
  });
  afterAll(() => {
    globalThis.Date = RealDate;
  });
}
