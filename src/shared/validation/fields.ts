import { z } from 'zod';

import { isCalendarDate } from '../time/manila.js';

// Shared field builders. Frozen after slice 0: modules compose these, they do not redefine them.
// GraphQL sends null for an omitted optional input, so every optional builder accepts null and
// undefined and yields undefined.

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const E164_PH = /^\+63\d{9,10}$/;

const clean = (value: unknown) =>
  typeof value === 'string' ? value.normalize('NFC').trim() : value;
const blankToUndefined = (value: unknown) => {
  const cleaned = clean(value);
  return cleaned === '' || cleaned === null ? undefined : cleaned;
};
/** Control characters other than tab and line breaks. */
const noControl = (value: string) =>
  ![...value].some((ch) => {
    const code = ch.codePointAt(0) ?? 0;
    return code < 32 ? code !== 9 && code !== 10 && code !== 13 : code === 127;
  });
const CONTROL_MESSAGE = { message: 'Contains characters that are not allowed.' };

/** Required text: trimmed, NFC, 1..max characters, no control characters. */
export const text = (max: number, min = 1) =>
  z.preprocess(clean, z.string().min(min).max(max).refine(noControl, CONTROL_MESSAGE));

/** Optional text: as `text`, and empty or null becomes undefined. */
export const optionalText = (max: number) =>
  z.preprocess(blankToUndefined, z.string().max(max).refine(noControl, CONTROL_MESSAGE).optional());

export const objectId = z
  .string()
  .regex(OBJECT_ID, { message: 'Not a valid id.' })
  .transform((v) => v.toLowerCase());

export const optionalObjectId = z.preprocess(blankToUndefined, objectId.optional());

export const personName = z.object({
  given: text(60),
  middle: optionalText(60),
  family: text(60),
  suffix: optionalText(10),
});

export const email = z.preprocess(
  (v) => (typeof v === 'string' ? v.normalize('NFC').trim().toLowerCase() : v),
  z.email({ message: 'Not a valid email address.' }).max(254),
);

export const optionalEmail = z.preprocess(blankToUndefined, email.optional());

/** Philippine number in E.164, e.g. +639171234567. */
export const phonePH = z.preprocess(
  clean,
  z.string().regex(E164_PH, { message: 'Use the format +63 followed by the number.' }),
);

export const optionalPhonePH = z.preprocess(blankToUndefined, phonePH.optional());

/** Calendar date 'YYYY-MM-DD' that exists. */
export const dateOnly = z
  .string()
  .refine(isCalendarDate, { message: 'Not a valid date (YYYY-MM-DD).' });

/** An instant; the DateTime scalar has already produced a Date. */
export const instant = z.date();

export const page = z.preprocess((v) => v ?? 1, z.number().int().min(1).max(100000));

export const pageSize = (fallback = 20) =>
  z.preprocess((v) => v ?? fallback, z.number().int().min(1).max(100));

export const expectedVersion = z.number().int().min(0);
