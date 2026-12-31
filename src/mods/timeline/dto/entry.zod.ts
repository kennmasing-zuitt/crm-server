import { z } from 'zod';

import { RECORD_TYPES } from '../../../core/ports.js';
import { objectId, text } from '../../../shared/validation/fields.js';
import { TIMELINE_LIMITS } from '../db/timelineEntry.model.js';
import { TIMELINE_KINDS } from '../kinds.js';

const metaValue = z.union([
  z.string().max(120),
  z.number().finite(),
  z.boolean(),
  z.null(),
  z.array(z.string().max(120)).max(20),
]);

export const RecordRefIn = z.object({ type: z.enum(RECORD_TYPES), id: objectId });

const TitledRef = RecordRefIn.extend({ title: text(TIMELINE_LIMITS.title) });

/** What ctx.timeline.add accepts. A malformed entry is a programming error, not user input. */
export const TimelineEntryIn = z.object({
  kind: z.enum(TIMELINE_KINDS as [string, ...string[]]),
  subject: TitledRef,
  refs: z.array(TitledRef).max(TIMELINE_LIMITS.refsMax),
  summary: text(TIMELINE_LIMITS.summary),
  meta: z.record(z.string().max(40), metaValue).default({}),
  at: z.date().optional(),
});
export type TimelineEntryData = z.output<typeof TimelineEntryIn>;

export const TIMELINE_PAGE_DEFAULT = 30;
export const TIMELINE_PAGE_MAX = 50;

export const TimelineArgs = z.object({
  ref: RecordRefIn,
  cursor: z.preprocess((v) => v ?? undefined, z.string().max(80).optional()),
  first: z.preprocess(
    (v) => v ?? TIMELINE_PAGE_DEFAULT,
    z.number().int().min(1).max(TIMELINE_PAGE_MAX),
  ),
});
