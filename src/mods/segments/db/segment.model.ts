import { type HydratedDocument, type InferSchemaType, model, Schema } from 'mongoose';

import { baseOptions, ObjectId, valueOptions } from '../../../core/db/schema.js';

/** Whitelisted contact (and company) fields a rule may test (plan C section 6). */
export const SEGMENT_FIELDS = [
  'LIFECYCLE',
  'SOURCE',
  'CITY',
  'PROVINCE',
  'TAG',
  'JOB_TITLE',
  'GENDER',
  'BIRTH_MONTH',
  'COMPANY_INDUSTRY',
  'COMPANY_SIZE',
  'CREATED_AT',
  'LAST_ACTIVITY_AT',
] as const;
export const SEGMENT_OPS = [
  'EQ',
  'NEQ',
  'IN',
  'CONTAINS',
  'BEFORE',
  'AFTER',
  'WITHIN_DAYS',
  'IS_EMPTY',
] as const;
export const GROUP_OPS = ['AND', 'OR'] as const;
export const SEGMENT_LIMITS = {
  name: 80,
  conditions: 20,
  groups: 5,
  values: 50,
  value: 120,
  days: 3660,
} as const;

const max = (limit: number, what: string) => ({
  validator: (list: unknown[]) => list.length <= limit,
  message: `At most ${limit} ${what}.`,
});

/**
 * One test. Which of value/values/days is set depends on op (checked by the zod DTO per field):
 * EQ/NEQ/CONTAINS/BEFORE/AFTER -> value; IN -> values; WITHIN_DAYS -> days; IS_EMPTY -> none.
 */
const conditionSchema = new Schema(
  {
    field: { type: String, enum: SEGMENT_FIELDS, required: true },
    op: { type: String, enum: SEGMENT_OPS, required: true },
    value: { type: String, maxlength: SEGMENT_LIMITS.value },
    values: {
      type: [{ type: String, maxlength: SEGMENT_LIMITS.value }],
      default: undefined,
      validate: max(SEGMENT_LIMITS.values, 'values'),
    },
    days: { type: Number, min: 1, max: SEGMENT_LIMITS.days },
  },
  valueOptions,
);

const conditions = {
  type: [conditionSchema],
  default: [],
  validate: max(SEGMENT_LIMITS.conditions, 'conditions'),
};

/** Depth 2: a nested group holds conditions only. */
const groupSchema = new Schema(
  { op: { type: String, enum: GROUP_OPS, required: true }, conditions },
  valueOptions,
);

const ruleSchema = new Schema(
  {
    op: { type: String, enum: GROUP_OPS, required: true },
    conditions,
    groups: { type: [groupSchema], default: [], validate: max(SEGMENT_LIMITS.groups, 'groups') },
  },
  valueOptions,
);

export const segmentSchema = new Schema(
  {
    /** Unique, case-insensitive. */
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: SEGMENT_LIMITS.name,
    },
    rule: { type: ruleSchema, required: true },
    ownerId: { type: ObjectId, required: true },
    /** Contact count at the last evaluation (create, update, preview of a saved segment, send). */
    lastCount: { type: Number, min: 0 },
    lastEvaluatedAt: Date,
    version: { type: Number, required: true, default: 1 },
  },
  { ...baseOptions, collection: 'segments' },
);

segmentSchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

segmentSchema.pre('validate', function ruleNotEmpty() {
  const rule = this.rule;
  if (rule && rule.conditions.length === 0 && rule.groups.length === 0) {
    this.invalidate('rule', 'A rule needs at least one condition.');
  }
});

export type Segment = InferSchemaType<typeof segmentSchema>;
export type SegmentDoc = HydratedDocument<Segment>;
export const SegmentModel = model('Segment', segmentSchema);
