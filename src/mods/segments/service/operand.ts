import { AppError } from '../../../core/errors/AppError.js';
import { isCalendarDate } from '../../../shared/time/manila.js';
import type { CompanyFieldTest } from '../../contacts/index.js';
import { FIELD_SPECS, OP_LABELS, type SegmentField, type SegmentOp } from './fields.js';

export interface Condition {
  field: SegmentField;
  op: SegmentOp;
  value?: string | null;
  values?: readonly string[] | null;
  days?: number | null;
}
export interface Rule {
  op: 'AND' | 'OR';
  conditions: readonly Condition[];
  groups: ReadonlyArray<{ op: 'AND' | 'OR'; conditions: readonly Condition[] }>;
}

export type CompanyIds = (test: CompanyFieldTest) => Promise<string[]>;

export const invalid = (where: string, message: string) =>
  new AppError('SEGMENT_RULE_INVALID', `${where}: ${message}`);

/** Exactly the operand the operator takes, each value valid for the field. */
export function operand(c: Condition, where: string): string[] {
  const spec = FIELD_SPECS[c.field];
  const label = `${spec.label} ${OP_LABELS[c.op]}`;
  if (!spec.ops.includes(c.op))
    throw invalid(where, `${spec.label} cannot use "${OP_LABELS[c.op]}".`);
  const has = { value: c.value != null, values: c.values != null, days: c.days != null };
  const want =
    c.op === 'IN'
      ? 'values'
      : c.op === 'WITHIN_DAYS'
        ? 'days'
        : c.op === 'IS_EMPTY'
          ? null
          : 'value';
  if (want && !has[want]) throw invalid(where, `${label} needs ${want}.`);
  for (const key of ['value', 'values', 'days'] as const) {
    if (key !== want && has[key]) throw invalid(where, `${label} takes no ${key}.`);
  }
  const list = want === 'value' ? [c.value!] : want === 'values' ? [...c.values!] : [];
  if (want === 'values' && list.length === 0)
    throw invalid(where, `${label} needs at least one value.`);
  for (const v of list) {
    if (spec.values && !spec.values.includes(v))
      throw invalid(where, `"${v}" is not a ${spec.label.toLowerCase()}.`);
    if (spec.kind === 'date' && !isCalendarDate(v))
      throw invalid(where, `${label} needs a date (YYYY-MM-DD).`);
  }
  return list;
}
