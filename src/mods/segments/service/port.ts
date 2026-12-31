import { isValidObjectId } from 'mongoose';

import type { PortCaller } from '../../../core/module.js';
import { SegmentModel } from '../db/segment.model.js';

const MAX_IDS = 200;
/** segments:read is A for every holder (DECISIONS 16): the key alone decides. */
const holds = (ctx: PortCaller) => ctx.permissions.has('segments:read') && ctx.principal !== null;

export async function canRead(ctx: PortCaller, id: string): Promise<boolean> {
  if (!holds(ctx) || !isValidObjectId(id)) return false;
  return (await SegmentModel.exists({ _id: id })) !== null;
}

/** {id, title = name} for existing segments, in input order; [] without the key. */
export async function describe(ctx: PortCaller, ids: readonly string[]) {
  if (!holds(ctx) || !ids.length) return [];
  const valid = [...new Set(ids)].filter((id) => isValidObjectId(id)).slice(0, MAX_IDS);
  const rows = await SegmentModel.find({ _id: { $in: valid } })
    .select('name')
    .lean<Array<{ _id: unknown; name: string }>>();
  const names = new Map(rows.map((row) => [String(row._id), row.name]));
  return ids.flatMap((id) => {
    const title = names.get(id);
    return title === undefined ? [] : [{ id, title }];
  });
}
