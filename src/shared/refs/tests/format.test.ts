import { describe, expect, it } from 'vitest';

import { buildRef, MAX_REF_SEQUENCE } from '../format.js';

describe('ticket reference format (Linea checked-reference convention)', () => {
  it('refuses invalid sequence, kind and year inputs', () => {
    for (const sequence of [0, -1, 1.5, NaN, Infinity, 10_000_000]) {
      expect(() => buildRef('TCK', 2026, sequence)).toThrow(/sequence/);
    }
    for (const year of [-1, 1.5, NaN, Infinity, 10_000]) {
      expect(() => buildRef('TCK', year, 1)).toThrow(/year/);
    }
    // @ts-expect-error runtime boundary must also refuse unsupported kinds
    expect(() => buildRef('APT', 2026, 1)).toThrow(/kind/);
  });
  it('pins kind digit 4, Manila year and seven-digit sequence', () => {
    expect(buildRef('TCK', 2026, 1)).toBe('TCK-26-0000001-4');
    expect(buildRef('TCK', 2026, 4573)).toBe('TCK-26-0004573-8');
    expect(buildRef('TCK', 2027, 1)).toBe('TCK-27-0000001-3');
    expect(buildRef('TCK', 2026, MAX_REF_SEQUENCE)).toBe('TCK-26-9999999-3');
  });
});
