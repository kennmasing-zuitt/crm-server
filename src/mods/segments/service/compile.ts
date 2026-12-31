import { Types } from 'mongoose';

import { AppError } from '../../../core/errors/AppError.js';
import { addDays, isCalendarDate, manilaDate, manilaInstant } from '../../../shared/time/manila.js';
import type { CompanyFieldTest, ContactSegmentFilter } from '../../contacts/index.js';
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

const invalid = (where: string, message: string) =>
  new AppError('SEGMENT_RULE_INVALID', `${where}: ${message}`);
/** Escaped for a literal match: raw input never becomes regex syntax. */
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const exact = (text: string) => new RegExp(`^${escape(text)}$`, 'i');
const set = (extra: Record<string, unknown>) => ({ $exists: true, $nin: [null, ''], ...extra });
const month = (m: string) => new RegExp(`^\\d{4}-${m.padStart(2, '0')}-`);

/** Exactly the operand the operator takes, each value valid for the field. */
function operand(c: Condition, where: string): string[] {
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

type Filter = Record<string, unknown>;

async function condition(
  c: Condition,
  where: string,
  now: Date,
  companyIds: CompanyIds,
): Promise<Filter> {
  const spec = FIELD_SPECS[c.field];
  const vs = operand(c, where);
  const v = vs[0] ?? '';
  const p = spec.path;
  switch (spec.kind) {
    case 'enum':
      return c.op === 'EQ'
        ? { [p]: v }
        : c.op === 'NEQ'
          ? { [p]: set({ $ne: v }) }
          : c.op === 'IN'
            ? { [p]: { $in: vs } }
            : { [p]: { $in: [null, ''] } };
    case 'text':
      if (c.op === 'EQ') return { [p]: exact(v) };
      if (c.op === 'NEQ') return { [p]: set({ $not: exact(v) }) };
      if (c.op === 'IN') return { [p]: { $in: vs.map(exact) } };
      if (c.op === 'CONTAINS') return { [p]: new RegExp(escape(v), 'i') };
      return { [p]: { $in: [null, ''] } };
    case 'tag':
      return c.op === 'EQ'
        ? { tags: v }
        : c.op === 'NEQ'
          ? { tags: { $ne: v } }
          : c.op === 'IN'
            ? { tags: { $in: vs } }
            : { 'tags.0': { $exists: false } };
    case 'month':
      return c.op === 'EQ'
        ? { [p]: month(v) }
        : c.op === 'NEQ'
          ? { [p]: set({ $not: month(v) }) }
          : c.op === 'IN'
            ? { [p]: { $in: vs.map(month) } }
            : { [p]: { $in: [null, ''] } };
    case 'date':
      if (c.op === 'BEFORE') return { [p]: { $lt: manilaInstant(v) } };
      if (c.op === 'AFTER') return { [p]: { $gte: manilaInstant(addDays(v, 1)) } };
      if (c.op === 'WITHIN_DAYS')
        return { [p]: { $gte: manilaInstant(addDays(manilaDate(now), -c.days!)) } };
      return { [p]: null };
    case 'company': {
      const op = c.op as CompanyFieldTest['op'];
      const ids = (await companyIds({ field: p as CompanyFieldTest['field'], op, values: vs })).map(
        (id) => new Types.ObjectId(id),
      );
      return op === 'IS_EMPTY'
        ? { $or: [{ companyId: { $in: ids } }, { companyId: null }] }
        : { companyId: { $in: ids } };
    }
  }
}

/**
 * Rule -> contacts filter (plan C section 6). Only whitelisted fields and operators; never
 * $where, $expr or regex syntax from input (text is escaped; months are built from 1-12).
 * Company fields resolve to company ids first. Throws SEGMENT_RULE_INVALID naming the condition.
 */
export async function compileRule(
  rule: Rule,
  now: Date,
  companyIds: CompanyIds,
): Promise<ContactSegmentFilter> {
  const total = rule.conditions.length + rule.groups.reduce((n, g) => n + g.conditions.length, 0);
  if (total === 0)
    throw new AppError('SEGMENT_RULE_INVALID', 'A rule needs at least one condition.');
  const parts: Filter[] = await Promise.all(
    rule.conditions.map((c, i) => condition(c, `Condition ${i + 1}`, now, companyIds)),
  );
  for (const [g, group] of rule.groups.entries()) {
    if (!group.conditions.length)
      throw invalid(`Group ${g + 1}`, 'A group needs at least one condition.');
    const inner = await Promise.all(
      group.conditions.map((c, i) =>
        condition(c, `Group ${g + 1}, condition ${i + 1}`, now, companyIds),
      ),
    );
    parts.push({ [group.op === 'AND' ? '$and' : '$or']: inner });
  }
  return { [rule.op === 'AND' ? '$and' : '$or']: parts };
}
