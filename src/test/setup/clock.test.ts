import { describe, expect, it } from 'vitest';

import { resolveFakeNow } from './clock.js';

describe('CRM_FAKE_NOW', () => {
  const real = Date.parse('2026-12-31T06:00:00Z'); // Thursday 14:00 Manila

  it('HH:MMZ is the next such UTC time, always in the future', () => {
    expect(new Date(resolveFakeNow('17:30Z', real)).toISOString()).toBe('2026-12-31T17:30:00.000Z');
    expect(new Date(resolveFakeNow('05:00Z', real)).toISOString()).toBe('2027-01-01T05:00:00.000Z');
  });

  it('saturday@HH:MMZ is the next Saturday on the Manila calendar', () => {
    expect(new Date(resolveFakeNow('saturday@03:00Z', real)).toISOString()).toBe(
      '2027-01-02T03:00:00.000Z',
    );
    // 20:00 UTC Friday is already Saturday 04:00 in Manila.
    expect(new Date(resolveFakeNow('saturday@20:00Z', real)).toISOString()).toBe(
      '2027-01-01T20:00:00.000Z',
    );
  });

  it('an exact instant is taken as is; nonsense throws', () => {
    expect(resolveFakeNow('2027-01-02T03:00:00Z', real)).toBe(Date.parse('2027-01-02T03:00:00Z'));
    expect(() => resolveFakeNow('next tuesday', real)).toThrow(/CRM_FAKE_NOW/);
  });

  it('when set, Date in this process follows it', () => {
    const at = process.env.CRM_FAKE_NOW_AT;
    if (!at) return;
    expect(Math.abs(Date.now() - Date.parse(at))).toBeLessThan(10 * 60_000);
    expect(Math.abs(new Date().getTime() - Date.parse(at))).toBeLessThan(10 * 60_000);
  });
});
