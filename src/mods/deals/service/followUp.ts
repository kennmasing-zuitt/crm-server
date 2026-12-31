import { AppError } from '../../../core/errors/AppError.js';
import { withTransaction } from '../../../core/db/transaction.js';
import { manilaDate } from '../../../shared/time/manila.js';
import { loadInScope, updateLoaded } from '../db/repo/load.js';
import { mapDeal } from '../dto/deal.map.js';
import { recordDeal, type WriteCtx } from './history.js';
import { isOpenStage } from './rules.js';

const invalidOn = (message: string) =>
  new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
    fields: [{ path: 'on', rule: 'invalid', message }],
  });

/**
 * setFollowUp: `on` is a Manila calendar date, today or later; note 0-200. Only an open deal takes
 * a follow-up (a closed deal never shows one: followUpDue and nextActivity ignore it).
 */
export async function setFollowUp(
  ctx: WriteCtx,
  args: { id: string; on: string; note?: string },
  now = new Date(),
) {
  const current = await loadInScope(ctx, 'deals:write', args.id);
  if (!isOpenStage(current.stage)) throw invalidOn('A closed deal takes no follow-up.');
  if (args.on < manilaDate(now)) throw invalidOn('Use today or a later date.');
  const update = args.note
    ? { $set: { followUpOn: args.on, followUpNote: args.note } }
    : { $set: { followUpOn: args.on }, $unset: { followUpNote: 1 as const } };
  const row = await withTransaction(async (session) => {
    const updated = await updateLoaded(current, update, session);
    const summary = `Follow-up set for ${args.on}`;
    await recordDeal(ctx, 'DEAL_FOLLOW_UP_SET', updated, summary, { followUpOn: args.on }, session);
    return updated;
  });
  return mapDeal(ctx, row, now);
}

/** clearFollowUp: removes the date and note; a deal without one is returned as it is. */
export async function clearFollowUp(ctx: WriteCtx, id: string, now = new Date()) {
  const current = await loadInScope(ctx, 'deals:write', id);
  if (!current.followUpOn && !current.followUpNote) return mapDeal(ctx, current, now);
  const row = await withTransaction(async (session) => {
    const update = { $unset: { followUpOn: 1 as const, followUpNote: 1 as const } };
    const updated = await updateLoaded(current, update, session);
    await recordDeal(ctx, 'DEAL_FOLLOW_UP_CLEARED', updated, 'Follow-up cleared', {}, session);
    return updated;
  });
  return mapDeal(ctx, row, now);
}
