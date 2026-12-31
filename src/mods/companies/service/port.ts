import { isValidObjectId } from 'mongoose';

import type { PortCaller } from '../../../core/graphql/context.js';
import type { SearchHit, TimelineEntry, WriteOptions } from '../../../core/ports.js';
import { ownerInScope, scopeFilter } from '../../../shared/authz/scope.js';
import type { CompanyFieldTest } from '../companies.port.js';
import { CompanyModel } from '../db/company.model.js';
import { NAME_COLLATION } from './cursor.js';
import { prefixClauses, queryWords } from './text.js';
import { CUSTOMER_TOUCH_KINDS } from './touch.js';

const KEY = 'companies:read';
const MAX_IDS = 200;
const validIds = (ids: readonly string[]) =>
  [...new Set(ids)].filter((id) => isValidObjectId(id)).slice(0, MAX_IDS);

/** canRead: exists (archived included) and inside the caller's companies:read scope. */
export async function canRead(ctx: PortCaller, id: string): Promise<boolean> {
  if (!ctx.scopes.has(KEY) || !isValidObjectId(id)) return false;
  const row = await CompanyModel.findById(id).select('ownerId').lean();
  return row !== null && ownerInScope(ctx, KEY, String(row.ownerId));
}

/** describe: {id, title = name} for readable ids, in input order. */
export async function describe(ctx: PortCaller, ids: readonly string[]) {
  const valid = validIds(ids);
  if (!ctx.scopes.has(KEY) || !valid.length) return [];
  const scope = await scopeFilter(ctx, KEY, 'ownerId');
  const rows = await CompanyModel.find({ $and: [scope, { _id: { $in: valid } }] })
    .select('name')
    .lean();
  const titles = new Map(rows.map((row) => [String(row._id), row.name]));
  return valid.flatMap((id) => {
    const title = titles.get(id);
    return title === undefined ? [] : [{ id, title }];
  });
}

/** search: non-archived companies in scope whose name word or domain starts with q. */
export async function search(ctx: PortCaller, q: string, first: number): Promise<SearchHit[]> {
  const words = queryWords(q);
  if (!ctx.scopes.has(KEY) || !words.length) return [];
  const scope = await scopeFilter(ctx, KEY, 'ownerId');
  const rows = await CompanyModel.find({
    $and: [scope, { archived: false }, ...prefixClauses(words)],
  })
    .select('name city domain')
    .collation(NAME_COLLATION)
    .sort({ name: 1, _id: 1 })
    .limit(Math.min(Math.max(first, 0), 8))
    .lean();
  return rows.map((row) => ({
    type: 'COMPANY',
    id: String(row._id),
    title: row.name,
    subtitle: row.city ?? row.domain ?? null,
  }));
}

/** idsWhere: non-archived companies passing one segment company-field test (not scoped). */
export async function idsWhere(test: CompanyFieldTest): Promise<string[]> {
  const field = test.field === 'industry' ? 'industry' : 'size';
  const values = test.values.filter((v): v is string => typeof v === 'string');
  const byOp: Record<CompanyFieldTest['op'], Record<string, unknown>> = {
    EQ: { [field]: { $in: values.slice(0, 1) } },
    IN: { [field]: { $in: values } },
    NEQ: { [field]: { $exists: true, $nin: values } },
    IS_EMPTY: { [field]: { $exists: false } },
  };
  const where = byOp[test.op];
  if (!where) return [];
  const rows = await CompanyModel.find({ archived: false, ...where })
    .select('_id')
    .sort({ _id: 1 })
    .lean();
  return rows.map((row) => String(row._id));
}

/** onTimeline: a customer touch moves lastActivityAt forward on every linked company. */
export async function onTimeline(entry: TimelineEntry, { session }: WriteOptions): Promise<void> {
  if (!CUSTOMER_TOUCH_KINDS.has(entry.kind)) return;
  const ids = validIds(entry.refs.filter((r) => r.type === 'COMPANY').map((r) => r.id));
  if (!ids.length) return;
  await CompanyModel.updateMany(
    {
      _id: { $in: ids },
      $or: [
        { lastActivityAt: { $exists: false } },
        { lastActivityAt: null },
        { lastActivityAt: { $lt: entry.at } },
      ],
    },
    { $set: { lastActivityAt: entry.at } },
    { session, timestamps: false },
  );
}
