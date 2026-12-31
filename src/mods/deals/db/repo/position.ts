import type { ClientSession } from 'mongoose';
import { Types } from 'mongoose';

import { AppError } from '../../../../core/errors/AppError.js';
import type { PortCaller } from '../../../../core/module.js';
import { type DealStage, DealModel } from '../deal.model.js';
import { findInScope } from './load.js';

// Board order: `position` ascending inside a stage column, shared by every owner's view (a scoped
// board shows a subsequence of the same order). A drop between two cards takes the midpoint;
// when the gap is too small for a float midpoint, the column is renumbered 1..n first.

const MIN_GAP = 1e-6;

const badBefore = () =>
  new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
    fields: [{ path: 'beforeId', rule: 'invalid', message: 'Not a deal in that column.' }],
  });

/** After the last card of the column (1 for an empty column). */
export async function endOfColumn(stage: DealStage, session: ClientSession): Promise<number> {
  const last = await DealModel.findOne({ stage })
    .sort({ position: -1 })
    .select('position')
    .session(session)
    .lean();
  return Math.floor(last?.position ?? 0) + 1;
}

async function renumber(stage: DealStage, session: ClientSession): Promise<void> {
  const rows = await DealModel.find({ stage })
    .sort({ position: 1, _id: 1 })
    .select('_id')
    .session(session)
    .lean();
  if (!rows.length) return;
  await DealModel.bulkWrite(
    rows.map((row, i) => ({
      updateOne: { filter: { _id: row._id }, update: { $set: { position: i + 1 } } },
    })),
    { session },
  );
}

/**
 * The position that places a deal right before `beforeId` in `stage`. beforeId must be another
 * deal already in that stage and readable by the caller; otherwise VALIDATION_ERROR (an id
 * outside the caller's scope reads exactly like an unknown one).
 */
export async function positionBefore(
  ctx: PortCaller,
  stage: DealStage,
  beforeId: string,
  movingId: string,
  session: ClientSession,
): Promise<number> {
  if (beforeId === movingId) throw badBefore();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const before = await findInScope(ctx, 'deals:read', beforeId, session);
    if (!before || before.stage !== stage) throw badBefore();
    const prev = await DealModel.findOne({
      stage,
      _id: { $ne: new Types.ObjectId(movingId) },
      $or: [
        { position: { $lt: before.position } },
        { position: before.position, _id: { $lt: before._id } },
      ],
    })
      .sort({ position: -1, _id: -1 })
      .select('position')
      .session(session)
      .lean();
    if (!prev) return before.position - 1;
    if (before.position - prev.position >= MIN_GAP) return (prev.position + before.position) / 2;
    await renumber(stage, session);
  }
  throw new Error('positionBefore: the column could not be renumbered.');
}
