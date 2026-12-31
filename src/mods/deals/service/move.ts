import { AppError } from '../../../core/errors/AppError.js';
import { withTransaction } from '../../../core/db/transaction.js';
import type { TimelineMetaValue } from '../../../core/module.js';
import { formatPesos } from '../../../shared/money.js';
import type { DealStage } from '../db/deal.model.js';
import { loadInScope, updateVersioned, versionConflict } from '../db/repo/load.js';
import { endOfColumn, positionBefore } from '../db/repo/position.js';
import { type DealRow, mapDeal } from '../dto/deal.map.js';
import type { MoveDealData } from '../dto/deals.zod.js';
import {
  type DealKind,
  LOST_REASON_LABEL,
  recordDeal,
  STAGE_LABEL,
  type WriteCtx,
} from './history.js';
import { isOpenStage } from './rules.js';

/** LOST needs a reason (LOST_REASON_REQUIRED); any other stage refuses one. */
function checkReason({ stage, lostReason, lostNote }: MoveDealData): void {
  if (stage === 'LOST' && !lostReason) {
    throw new AppError('LOST_REASON_REQUIRED', 'Pick the reason this deal was lost.');
  }
  if (stage !== 'LOST' && (lostReason || lostNote)) {
    throw new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
      fields: [
        { path: 'lostReason', rule: 'invalid', message: 'Only a lost deal takes a reason.' },
      ],
    });
  }
}

/** The $set / $unset of a move: closing stamps closedAt, reopening clears it and the reason. */
function moveUpdate(current: DealRow, args: MoveDealData, position: number, now: Date) {
  const { stage, lostReason, lostNote } = args;
  const changed = stage !== current.stage;
  const set: Record<string, unknown> = { stage, position };
  const unset: Record<string, 1> = {};
  if (changed) set.stageChangedAt = now;
  if (isOpenStage(stage)) unset.closedAt = 1;
  else if (changed || !current.closedAt) set.closedAt = now;
  if (stage === 'LOST') {
    set.lostReason = lostReason;
    if (lostNote) set.lostNote = lostNote;
    else unset.lostNote = 1;
  } else {
    unset.lostReason = 1;
    unset.lostNote = 1;
  }
  return Object.keys(unset).length ? { $set: set, $unset: unset } : { $set: set };
}

function entryFor(
  from: DealStage,
  row: DealRow,
): { kind: DealKind; summary: string; meta: Record<string, TimelineMetaValue> } {
  const was = `was ${STAGE_LABEL[from]}`;
  if (row.stage === 'WON') {
    return {
      kind: 'DEAL_WON',
      summary: `Won at ${formatPesos(row.amount)} (${was})`,
      meta: { from },
    };
  }
  if (row.stage === 'LOST') {
    const reason = LOST_REASON_LABEL[row.lostReason ?? ''] ?? 'Other';
    return {
      kind: 'DEAL_LOST',
      summary: `Lost: ${reason} (${was})`,
      meta: { from, lostReason: row.lostReason ?? null },
    };
  }
  return {
    kind: 'DEAL_STAGE_CHANGED',
    summary: `Moved from ${STAGE_LABEL[from]} to ${STAGE_LABEL[row.stage]}`,
    meta: { from, to: row.stage },
  };
}

/**
 * moveDeal (one drag): stage + place before beforeId (null = end of the column), atomically at
 * expectedVersion. WON/LOST stamp closedAt (server time); LOST keeps the reason and note; moving
 * back to an open stage reopens the deal. A stage change writes DEAL_STAGE_CHANGED, DEAL_WON or
 * DEAL_LOST in the same transaction; a reorder inside a column writes no entry.
 */
export async function moveDeal(ctx: WriteCtx, args: MoveDealData, now = new Date()) {
  checkReason(args);
  const current = await loadInScope(ctx, 'deals:write', args.id);
  if (current.version !== args.expectedVersion) throw versionConflict(current.version);
  const row = await withTransaction(async (session) => {
    const position = args.beforeId
      ? await positionBefore(ctx, args.stage, args.beforeId, args.id, session)
      : await endOfColumn(args.stage, session);
    const update = moveUpdate(current, args, position, now);
    const moved = await updateVersioned(ctx, args.id, args.expectedVersion, update, session);
    if (moved.stage !== current.stage) {
      const { kind, summary, meta } = entryFor(current.stage, moved);
      await recordDeal(ctx, kind, moved, summary, meta, session);
    }
    return moved;
  });
  return mapDeal(ctx, row, now);
}
