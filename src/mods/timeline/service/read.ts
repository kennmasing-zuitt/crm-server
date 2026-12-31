import { Types } from 'mongoose';

import { AppError } from '../../../core/errors/AppError.js';
import type { RecordRefInput, TimelineEntry } from '../../../core/ports.js';
import { TimelineEntryModel } from '../db/timelineEntry.model.js';
import { toEntry } from './map.js';

interface Cursor {
  at: Date;
  id: Types.ObjectId;
}

export function encodeCursor(entry: Pick<TimelineEntry, 'at' | 'id'>): string {
  return Buffer.from(`${entry.at.toISOString()}|${entry.id}`, 'utf8').toString('base64url');
}

export function decodeCursor(raw: string): Cursor {
  const [iso = '', id = ''] = Buffer.from(raw, 'base64url').toString('utf8').split('|');
  const at = new Date(iso);
  if (Number.isNaN(at.getTime()) || !Types.ObjectId.isValid(id) || id.length !== 24) {
    throw new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
      fields: [{ path: 'cursor', rule: 'invalid', message: 'Not a valid value.' }],
    });
  }
  return { at, id: new Types.ObjectId(id) };
}

const onRecord = (ref: RecordRefInput) => ({
  refs: { $elemMatch: { type: ref.type, id: new Types.ObjectId(ref.id) } },
});

/** One page, newest first, keyed by (at, _id). The caller has already checked read access. */
export async function pageFor(
  ref: RecordRefInput,
  first: number,
  cursor?: string,
): Promise<{ entries: TimelineEntry[]; nextCursor: string | null }> {
  const after = cursor ? decodeCursor(cursor) : null;
  const where = after
    ? {
        ...onRecord(ref),
        $or: [{ at: { $lt: after.at } }, { at: after.at, _id: { $lt: after.id } }],
      }
    : onRecord(ref);
  const docs = await TimelineEntryModel.find(where)
    .sort({ at: -1, _id: -1 })
    .limit(first + 1)
    .lean();
  const entries = docs.slice(0, first).map((doc) => toEntry(doc));
  const last = entries.at(-1);
  return { entries, nextCursor: docs.length > first && last ? encodeCursor(last) : null };
}

/** The newest entry on the record, or null (port: latestFor). */
export async function latestFor(ref: RecordRefInput): Promise<TimelineEntry | null> {
  if (!Types.ObjectId.isValid(ref.id)) return null;
  const doc = await TimelineEntryModel.findOne(onRecord(ref)).sort({ at: -1, _id: -1 }).lean();
  return doc ? toEntry(doc) : null;
}
