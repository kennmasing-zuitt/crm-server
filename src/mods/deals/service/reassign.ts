import { withTransaction } from '../../../core/db/transaction.js';
import { usersPort } from '../../users/index.js';
import { loadInScope, updateLoaded } from '../db/repo/load.js';
import { mapDeal } from '../dto/deal.map.js';
import { recordDeal, type WriteCtx } from './history.js';
import { assertEligibleOwner } from './owner.js';

/**
 * reassignDeal [deals:reassign]: the deal must be inside the caller's deals:reassign scope
 * (outside = NOT_FOUND), the new owner an active sales account inside it too (Sales Manager: their
 * team; admins: every sales account), else OWNER_NOT_ELIGIBLE. The same owner again changes
 * nothing. DEAL_REASSIGNED carries both owner ids.
 */
export async function reassignDeal(
  ctx: WriteCtx,
  args: { id: string; ownerId: string },
  now = new Date(),
) {
  const current = await loadInScope(ctx, 'deals:reassign', args.id);
  await assertEligibleOwner(ctx, 'deals:reassign', args.ownerId);
  const fromOwnerId = String(current.ownerId);
  if (fromOwnerId === args.ownerId) return mapDeal(ctx, current, now);
  const people = new Map(
    (await usersPort.refsOf([fromOwnerId, args.ownerId])).map((p) => [p.id, p.name]),
  );
  const row = await withTransaction(async (session) => {
    const updated = await updateLoaded(current, { $set: { ownerId: args.ownerId } }, session);
    const from = people.get(fromOwnerId) ?? 'a former owner';
    const to = people.get(args.ownerId) ?? 'a new owner';
    await recordDeal(
      ctx,
      'DEAL_REASSIGNED',
      updated,
      `Reassigned from ${from} to ${to}`.slice(0, 200),
      { fromOwnerId, toOwnerId: args.ownerId },
      session,
    );
    return updated;
  });
  return mapDeal(ctx, row, now);
}
