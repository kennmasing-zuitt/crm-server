import { z } from 'zod';

import { expectedVersion, objectId, text } from '../../../shared/validation/fields.js';
import { GROUP_OPS, SEGMENT_FIELDS, SEGMENT_LIMITS, SEGMENT_OPS } from '../db/segment.model.js';

const absent = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === null ? undefined : v), schema.optional());

const value = text(SEGMENT_LIMITS.value);

/** Shape and limits only (VALIDATION_ERROR); field x operator pairing is compile's job. */
const ConditionIn = z.object({
  field: z.enum(SEGMENT_FIELDS),
  op: z.enum(SEGMENT_OPS),
  value: absent(value),
  values: absent(z.array(value).min(1).max(SEGMENT_LIMITS.values)),
  days: absent(z.number().int().min(1).max(SEGMENT_LIMITS.days)),
});

const GroupIn = z.object({
  op: z.enum(GROUP_OPS),
  conditions: z.array(ConditionIn).min(1).max(SEGMENT_LIMITS.conditions),
});

export const RuleIn = z.object({
  op: z.enum(GROUP_OPS),
  conditions: z.array(ConditionIn).max(SEGMENT_LIMITS.conditions),
  groups: z.preprocess((v) => v ?? [], z.array(GroupIn).max(SEGMENT_LIMITS.groups)),
});
export type RuleInput = z.output<typeof RuleIn>;

const SegmentIn = z.object({ name: text(SEGMENT_LIMITS.name), rule: RuleIn });
export type SegmentInput = z.output<typeof SegmentIn>;

export const PreviewArgs = z.object({ rule: RuleIn });
export const IdArgs = z.object({ id: objectId });
export const CreateArgs = z.object({ input: SegmentIn });
export const UpdateArgs = z.object({ id: objectId, expectedVersion, input: SegmentIn });
export const DeleteArgs = z.object({ id: objectId, expectedVersion });
