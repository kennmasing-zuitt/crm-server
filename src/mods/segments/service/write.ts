import { Types } from 'mongoose';

import { AppError } from '../../../core/errors/AppError.js';
import { isDuplicateKey, withTransaction } from '../../../core/db/transaction.js';
import type { PortCaller, RequestContext } from '../../../core/module.js';
import type { Segment } from '../../../generated/graphql.js';
import { requirePrincipal } from '../../../shared/authz/requirePermission.js';
import { SegmentModel } from '../db/segment.model.js';
import type { SegmentInput } from '../dto/segments.zod.js';
import { type SegmentDeps, segmentDeps, type SegmentRow, toSegments } from './deps.js';
import { loadSegment, run } from './read.js';

export type WriteCaller = PortCaller & Pick<RequestContext, 'timeline'>;

const nameTaken = () =>
  new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
    fields: [
      { path: 'input.name', rule: 'taken', message: 'A segment with this name already exists.' },
    ],
  });
const stale = (current: number) =>
  new AppError('VERSION_CONFLICT', 'This segment changed since you opened it. Reload and retry.', {
    currentVersion: current,
  });

/** A duplicate name (unique index, case-insensitive) becomes a field error on input.name. */
async function named<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isDuplicateKey(error)) throw nameTaken();
    throw error;
  }
}

const single = async (row: SegmentRow, deps: SegmentDeps) => (await toSegments([row], deps))[0]!;

/** createSegment: validated rule, counted now, with SEGMENT_CREATED in the same transaction. */
export async function createSegment(
  ctx: WriteCaller,
  input: SegmentInput,
  deps: SegmentDeps = segmentDeps,
): Promise<Segment> {
  const me = requirePrincipal(ctx);
  const { total } = await run(input.rule, { limit: 0 }, deps);
  const row = await named(() =>
    withTransaction(async (session) => {
      const now = deps.now();
      const [doc] = await SegmentModel.create(
        [
          {
            name: input.name,
            rule: input.rule,
            ownerId: new Types.ObjectId(me.id),
            lastCount: total,
            lastEvaluatedAt: now,
          },
        ],
        { session },
      );
      const id = String(doc!._id);
      await ctx.timeline.add(
        {
          kind: 'SEGMENT_CREATED',
          subject: { type: 'SEGMENT', id, title: input.name },
          refs: [],
          summary: `Segment created with ${total} contacts`,
          meta: {},
        },
        { session },
      );
      return doc!.toObject() as unknown as SegmentRow;
    }),
  );
  return single(row, deps);
}

/** updateSegment: compare-and-set on version; the count is refreshed. */
export async function updateSegment(
  ctx: WriteCaller,
  input: { id: string; expectedVersion: number; input: SegmentInput },
  deps: SegmentDeps = segmentDeps,
): Promise<Segment> {
  const current = await loadSegment(ctx, input.id);
  if (current.version !== input.expectedVersion) throw stale(current.version);
  const { total } = await run(input.input.rule, { limit: 0 }, deps);
  const row = await named(() =>
    SegmentModel.findOneAndUpdate(
      { _id: current._id, version: input.expectedVersion },
      {
        $set: {
          name: input.input.name,
          rule: input.input.rule,
          lastCount: total,
          lastEvaluatedAt: deps.now(),
        },
        $inc: { version: 1 },
      },
      { returnDocument: 'after', runValidators: true },
    ).lean<SegmentRow>(),
  );
  if (!row) throw stale((await loadSegment(ctx, input.id)).version);
  return single(row, deps);
}

/** deleteSegment: SEGMENT_IN_USE while a campaign references it; VERSION_CONFLICT when stale. */
export async function deleteSegment(
  ctx: WriteCaller,
  input: { id: string; expectedVersion: number },
  deps: SegmentDeps = segmentDeps,
): Promise<boolean> {
  const current = await loadSegment(ctx, input.id);
  if (current.version !== input.expectedVersion) throw stale(current.version);
  if (await deps.inUse(input.id)) {
    throw new AppError('SEGMENT_IN_USE', 'A campaign uses this segment, so it cannot be deleted.');
  }
  const gone = await SegmentModel.deleteOne({ _id: current._id, version: input.expectedVersion });
  if (gone.deletedCount !== 1) throw stale((await loadSegment(ctx, input.id)).version);
  return true;
}
