import { Types } from 'mongoose';

import { AppError } from '../../../core/errors/AppError.js';
import { addDays, manilaDate, manilaInstant } from '../../../shared/time/manila.js';
import type { CompanyFieldTest, ContactSegmentFilter } from '../../contacts/index.js';
import { FIELD_SPECS } from './fields.js';
import { type CompanyIds, type Condition, invalid, operand, type Rule } from './operand.js';

export type { CompanyIds, Condition, Rule } from './operand.js';

type Filter = Record<string, unknown>;

/** Escaped for a literal match: raw input never becomes regex syntax. */
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ci = (pattern: string) => ({ $regex: pattern, $options: 'i' });
const exact = (text: string) => ci(`^${escape(text)}$`);
/** Birth month on a 'YYYY-MM-DD' string; built from a validated 1-12, never from text. */
const month = (m: string) => ({ $regex: `^\\d{4}-${m.padStart(2, '0')}-` });
/** Set (not missing, null or blank) and passing `test`. */
const set = (test: Filter) => ({ $exists: true, $nin: [null, ''], ...test });
const anyOf = (path: string, tests: readonly Filter[]) => ({
  $or: tests.map((t) => ({ [path]: t })),
});
const blank = (path: string) => ({ [path]: { $in: [null, ''] } });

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
      if (c.op === 'EQ') return { [p]: v };
      if (c.op === 'NEQ') return { [p]: set({ $ne: v }) };
      return c.op === 'IN' ? { [p]: { $in: vs } } : blank(p);
    case 'text':
      if (c.op === 'EQ') return { [p]: exact(v) };
      if (c.op === 'NEQ') return { [p]: set({ $not: exact(v) }) };
      if (c.op === 'IN') return anyOf(p, vs.map(exact));
      return c.op === 'CONTAINS' ? { [p]: ci(escape(v)) } : blank(p);
    case 'tag':
      if (c.op === 'EQ') return { tags: v };
      if (c.op === 'NEQ') return { tags: { $ne: v } };
      return c.op === 'IN' ? { tags: { $in: vs } } : { $or: [{ tags: [] }, { tags: null }] };
    case 'month':
      if (c.op === 'EQ') return { [p]: month(v) };
      if (c.op === 'NEQ') return { [p]: set({ $not: month(v) }) };
      return c.op === 'IN' ? anyOf(p, vs.map(month)) : blank(p);
    case 'date':
      if (c.op === 'BEFORE') return { [p]: { $lt: manilaInstant(v) } };
      if (c.op === 'AFTER') return { [p]: { $gte: manilaInstant(addDays(v, 1)) } };
      if (c.op === 'WITHIN_DAYS')
        return { [p]: { $gte: manilaInstant(addDays(manilaDate(now), -c.days!)) } };
      return { [p]: null };
    case 'company': {
      const op = c.op as CompanyFieldTest['op'];
      const found = await companyIds({ field: p as CompanyFieldTest['field'], op, values: vs });
      const ids = found.map((id) => new Types.ObjectId(id));
      return op === 'IS_EMPTY'
        ? { $or: [{ companyId: { $in: ids } }, { companyId: null }] }
        : { companyId: { $in: ids } };
    }
  }
}

/**
 * Rule -> contacts filter (plan C section 6), in the plain form contactsPort.segmentQuery
 * accepts: whitelisted contact paths; $eq/$ne/$in/$nin/$lt/$gte/$exists/$not; string $regex with
 * at most the i option (text escaped, months built from 1-12); $and/$or. Never $where or $expr.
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
