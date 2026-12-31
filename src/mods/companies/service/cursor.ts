import { Types } from 'mongoose';

import { AppError } from '../../../core/errors/AppError.js';

// Keyset cursors over a collated sort: base64url of JSON [sortValues..., id]. Shared with
// contacts through the companies index.

const invalid = () =>
  new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
    fields: [{ path: 'cursor', rule: 'invalid', message: 'Not a valid value.' }],
  });

export function encodeCursor(values: readonly string[], id: string): string {
  return Buffer.from(JSON.stringify([...values, id]), 'utf8').toString('base64url');
}

export function decodeCursor(raw: string, size: number): { values: string[]; id: Types.ObjectId } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
  } catch {
    throw invalid();
  }
  if (!Array.isArray(parsed) || parsed.length !== size + 1) throw invalid();
  if (!parsed.every((part) => typeof part === 'string')) throw invalid();
  const id = parsed[size] as string;
  if (!/^[0-9a-f]{24}$/i.test(id)) throw invalid();
  return { values: parsed.slice(0, size) as string[], id: new Types.ObjectId(id) };
}

/**
 * The "after this row" filter for an ascending sort on `fields` then _id (the query must use the
 * same collation as the sort, so equality and order agree).
 */
export function afterFilter(
  fields: readonly string[],
  values: readonly string[],
  id: Types.ObjectId,
) {
  const or: Record<string, unknown>[] = [];
  fields.forEach((field, i) => {
    const equal = Object.fromEntries(fields.slice(0, i).map((f, j) => [f, values[j]]));
    or.push({ ...equal, [field]: { $gt: values[i] } });
  });
  or.push({ ...Object.fromEntries(fields.map((f, j) => [f, values[j]])), _id: { $gt: id } });
  return { $or: or };
}

/** English, case- and accent-insensitive ordering for names. */
export const NAME_COLLATION = { locale: 'en', strength: 1 } as const;
