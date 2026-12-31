import { Types } from 'mongoose';

import { AppError } from '../../../core/errors/AppError.js';

// Keyset cursors: (sort value, _id) as base64url. A cursor that does not decode is a
// VALIDATION_ERROR on `cursor`, never a silent first page.

const badCursor = () =>
  new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
    fields: [{ path: 'cursor', rule: 'invalid', message: 'Not a valid value.' }],
  });

export const encodeCursor = (value: string, id: unknown) =>
  Buffer.from(`${value}|${String(id)}`, 'utf8').toString('base64url');

function split(raw: string): [string, Types.ObjectId] {
  const [value = '', id = ''] = Buffer.from(raw, 'base64url').toString('utf8').split('|');
  if (!value || id.length !== 24 || !Types.ObjectId.isValid(id)) throw badCursor();
  return [value, new Types.ObjectId(id)];
}

/** A (Date, _id) cursor. */
export function decodeInstant(raw: string): { at: Date; id: Types.ObjectId } {
  const [value, id] = split(raw);
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) throw badCursor();
  return { at, id };
}

/** A ('YYYY-MM-DD', _id) cursor. */
export function decodeDay(raw: string): { day: string; id: Types.ObjectId } {
  const [day, id] = split(raw);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw badCursor();
  return { day, id };
}

/** One page from `limit + 1` rows: the rows to show and the next cursor (null on the last page). */
export function pageOf<T>(rows: T[], first: number, cursorOf: (row: T) => string) {
  const items = rows.slice(0, first);
  const last = items.at(-1);
  return { items, nextCursor: rows.length > first && last ? cursorOf(last) : null };
}
