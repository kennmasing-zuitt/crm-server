import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { AppError } from '../../core/errors/AppError.js';
import { displayName, toPersonName } from '../person/name.js';
import {
  addDays,
  ageYears,
  isCalendarDate,
  isHalfHour,
  manilaDate,
  manilaInstant,
  manilaTime,
  manilaYear,
  weekday,
} from '../time/manila.js';
import {
  dateOnly,
  email,
  objectId,
  optionalText,
  page,
  pageSize,
  personName,
  phonePH,
  text,
} from '../validation/fields.js';
import { issue, parse } from '../validation/parse.js';

const fieldsOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    if (error instanceof AppError && error.code === 'VALIDATION_ERROR') return error.extra.fields;
    throw error;
  }
  return null;
};

describe('parse maps zod issues to extensions.fields', () => {
  const Schema = z.object({
    input: z.object({ reason: text(200), note: optionalText(10), name: personName, n: pageSize() }),
  });
  const valid = {
    reason: ' Ubo  ',
    note: null,
    name: { given: 'Rosario', family: 'Aquino' },
    n: null,
  };

  it('returns trimmed, NFC-normalised values; empty optional text becomes undefined', () => {
    const out = parse(Schema, { input: { ...valid, note: '   ', reason: ' Pen\u0303a ' } });
    expect(out.input.reason).toBe('Pe\u00f1a');
    expect(out.input.note).toBeUndefined();
    expect(out.input.name.middle).toBeUndefined();
    expect(out.input.n).toBe(20);
  });

  it('names each broken field with a rule and a sentence', () => {
    const fields = fieldsOf(() =>
      parse(Schema, {
        input: {
          reason: 'x'.repeat(201),
          note: 'labing-isang titik',
          name: { given: '', family: 'A' },
          n: 101,
        },
      }),
    );
    expect(fields).toEqual([
      { path: 'input.reason', rule: 'too_long', message: 'At most 200 characters.' },
      { path: 'input.note', rule: 'too_long', message: 'At most 10 characters.' },
      { path: 'input.name.given', rule: 'required', message: 'Required.' },
      { path: 'input.n', rule: 'too_big', message: 'Must be at most 100.' },
    ]);
  });

  it('rejects control characters but keeps line breaks and tabs', () => {
    expect(parse(text(50), 'una\nikalawa\tikatlo')).toBe('una\nikalawa\tikatlo');
    expect(fieldsOf(() => parse(text(50), `masama${String.fromCharCode(0)}`))?.[0]?.rule).toBe(
      'invalid',
    );
    expect(fieldsOf(() => parse(text(50), `masama${String.fromCharCode(27)}[31m`))).toHaveLength(1);
  });

  it('carries a custom rule name from issue()', () => {
    const Custom = z.object({ allergies: z.array(z.string()) }).superRefine((value, ctx) => {
      if (value.allergies.length) ctx.addIssue(issue(['allergies'], 'conflict', 'Must be empty.'));
    });
    expect(fieldsOf(() => parse(Custom, { allergies: ['Penicillin'] }))).toEqual([
      { path: 'allergies', rule: 'conflict', message: 'Must be empty.' },
    ]);
  });
});

describe('field builders', () => {
  it.each([
    [objectId, '64B000000000000000000001', true],
    [objectId, '64b000000000000000000001', true],
    [objectId, '64b00000000000000000000', false],
    [objectId, { $ne: null }, false],
    [email, '  Super-Admin@CRM.local ', true],
    [email, 'walang-at-sign', false],
    [email, `${'a'.repeat(250)}@x.ph`, false],
    [phonePH, '+639171234567', true],
    [phonePH, '09171234567', false],
    [phonePH, '+63917123456789', false],
    [dateOnly, '2024-02-29', true],
    [dateOnly, '2026-02-29', false],
    [dateOnly, '2026-2-9', false],
    [page, 0, false],
    [page, null, true],
    [pageSize(), 100, true],
    [pageSize(), 0, false],
    [pageSize(), 2.5, false],
  ])('%#: %j -> %s', (schema, value, ok) => {
    expect((schema as z.ZodType).safeParse(value).success).toBe(ok);
  });

  it('email is lowercased and trimmed', () => {
    expect(parse(email, '  Super-Admin@CRM.local ')).toBe('super-admin@crm.local');
  });
});

describe('Manila time (UTC+08:00, no DST)', () => {
  it('a slot at 08:00 Manila is 00:00Z', () => {
    expect(manilaInstant('2026-12-24', '08:00').toISOString()).toBe('2026-12-24T00:00:00.000Z');
    expect(manilaInstant('2026-12-24').toISOString()).toBe('2026-12-23T16:00:00.000Z');
  });

  it('calendar date, time and year roll over at Manila midnight', () => {
    const lateUtc = new Date('2026-12-31T16:30:00.000Z');
    expect(manilaDate(lateUtc)).toBe('2027-01-01');
    expect(manilaTime(lateUtc)).toBe('00:30');
    expect(manilaYear(lateUtc)).toBe(2027);
    expect(manilaDate(new Date('2026-12-31T15:59:59.000Z'))).toBe('2026-12-31');
  });

  it('weekday is ISO (Monday = 1, Sunday = 7); addDays crosses months', () => {
    expect(weekday('2026-12-21')).toBe(1);
    expect(weekday('2026-12-27')).toBe(7);
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });

  it('age counts completed years', () => {
    expect(ageYears('1984-03-12', '2026-03-11')).toBe(41);
    expect(ageYears('1984-03-12', '2026-03-12')).toBe(42);
    expect(ageYears('2019-06-21', '2026-12-24')).toBe(7);
    expect(ageYears('2026-12-24', '2026-12-24')).toBe(0);
  });

  it('validates calendar dates and half-hour times', () => {
    expect(isCalendarDate('2026-04-31')).toBe(false);
    expect(isCalendarDate('2026-04-30')).toBe(true);
    expect(['08:00', '16:30', '23:30'].every(isHalfHour)).toBe(true);
    expect(['08:15', '24:00', '8:00'].some(isHalfHour)).toBe(false);
  });
});

describe('person names', () => {
  it('display joins the parts in reading order and skips empty ones', () => {
    const name = { given: 'Juan Miguel', middle: 'Santos', family: 'Garcia', suffix: 'Jr.' };
    expect(displayName(name)).toBe('Juan Miguel Santos Garcia Jr.');
    expect(displayName({ given: 'Rosario', middle: null, family: 'Aquino' })).toBe(
      'Rosario Aquino',
    );
    expect(toPersonName({ given: 'Rosario', family: 'Aquino' })).toEqual({
      given: 'Rosario',
      middle: null,
      family: 'Aquino',
      suffix: null,
      display: 'Rosario Aquino',
    });
  });
});
