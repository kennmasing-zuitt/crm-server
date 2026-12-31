import { isValidObjectId, Types } from 'mongoose';

import { AppError } from '../../../core/errors/AppError.js';
import { NAME_COLLATION } from '../../companies/index.js';
import type { ContactSegmentFilter, SegmentQueryOptions } from '../contacts.port.js';
import { ContactModel } from '../db/contact.model.js';

/** Contact fields a segment rule may test (plan C section 6 SegmentField, mapped to paths). */
const FIELDS = new Set([
  'lifecycle',
  'source',
  'city',
  'province',
  'tags',
  'jobTitle',
  'gender',
  'birthDate',
  'companyId',
  'createdAt',
  'lastActivityAt',
  'email',
]);
const OPERATORS = new Set([
  '$eq',
  '$ne',
  '$in',
  '$nin',
  '$gt',
  '$gte',
  '$lt',
  '$lte',
  '$exists',
  '$regex',
  '$options',
  '$not',
]);
const LOGICAL = new Set(['$and', '$or', '$nor']);
const MAX_DEPTH = 6;
const MAX_LIMIT = 5001;

const refuse = () =>
  new AppError('SEGMENT_RULE_INVALID', 'This rule uses a field or operator that is not allowed.');

const isPlainValue = (v: unknown) =>
  v === null ||
  ['string', 'number', 'boolean'].includes(typeof v) ||
  v instanceof Date ||
  v instanceof Types.ObjectId;

function checkCondition(value: unknown, depth: number): void {
  if (isPlainValue(value)) return;
  if (Array.isArray(value)) {
    if (!value.every(isPlainValue)) throw refuse();
    return;
  }
  if (typeof value !== 'object' || depth > MAX_DEPTH) throw refuse();
  for (const [op, operand] of Object.entries(value as Record<string, unknown>)) {
    if (!OPERATORS.has(op)) throw refuse();
    if (op === '$regex' && typeof operand !== 'string') throw refuse();
    if (op === '$options' && (typeof operand !== 'string' || !/^i?$/.test(operand))) throw refuse();
    if (op === '$not' && (typeof operand !== 'object' || operand === null)) throw refuse();
    if (op === '$not') checkCondition(operand, depth + 1);
    else if (op !== '$regex' && op !== '$options') checkCondition(operand, depth + 1);
  }
}

/**
 * Whitelist check of a filter built by segments' compiler: only listed contact fields, plain
 * comparison operators, string $regex with at most the i option, and $and/$or/$nor of the same.
 * Anything else ($where, $expr, $function, unknown paths, nested objects) is refused.
 */
export function assertSegmentFilter(filter: unknown, depth = 0): void {
  if (typeof filter !== 'object' || filter === null || Array.isArray(filter) || depth > MAX_DEPTH) {
    throw refuse();
  }
  for (const [key, value] of Object.entries(filter)) {
    if (LOGICAL.has(key)) {
      if (!Array.isArray(value) || !value.length) throw refuse();
      for (const part of value) assertSegmentFilter(part, depth + 1);
    } else if (FIELDS.has(key)) {
      checkCondition(value, depth + 1);
    } else {
      throw refuse();
    }
  }
}

/** segmentQuery: non-archived matches (not caller-scoped); total and the first `limit` ids. */
export async function segmentQuery(
  filter: ContactSegmentFilter,
  options: SegmentQueryOptions,
): Promise<{ total: number; ids: string[] }> {
  assertSegmentFilter(filter);
  const limit = Math.min(Math.max(Math.trunc(options.limit) || 0, 0), MAX_LIMIT);
  const where = {
    $and: [
      filter,
      { archived: false },
      ...(options.withEmail ? [{ email: { $type: 'string' } }] : []),
    ],
  };
  const [total, rows] = await Promise.all([
    ContactModel.countDocuments(where).collation(NAME_COLLATION),
    limit
      ? ContactModel.find(where)
          .select('_id')
          .collation(NAME_COLLATION)
          .sort({ 'name.family': 1, 'name.given': 1, _id: 1 })
          .limit(limit)
          .lean()
      : Promise.resolve([]),
  ]);
  return { total, ids: rows.map((row) => String(row._id)).filter((id) => isValidObjectId(id)) };
}
