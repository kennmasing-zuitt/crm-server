import { withTransaction } from '../../../core/db/transaction.js';
import { requirePrincipal } from '../../../shared/authz/requirePermission.js';
import { formatPesos } from '../../../shared/money.js';
import { DealModel } from '../db/deal.model.js';
import { endOfColumn } from '../db/repo/position.js';
import { type DealRow, mapDeal } from '../dto/deal.map.js';
import type { CreateDealData } from '../dto/deals.zod.js';
import { recordDeal, STAGE_LABEL, type WriteCtx } from './history.js';
import { checkCompany, checkContacts } from './links.js';
import { assertEligibleOwner } from './owner.js';
import { tokensOf } from './tokens.js';

/**
 * createDeal: the company and every contact must be readable by the caller; the owner (default:
 * the caller) an active sales account inside the caller's deals:write scope. The deal goes to the
 * end of its column, and DEAL_CREATED lands on the deal, company and contacts in the same
 * transaction.
 */
export async function createDeal(ctx: WriteCtx, input: CreateDealData, now = new Date()) {
  const ownerId = input.ownerId ?? requirePrincipal(ctx).id;
  await checkCompany(ctx, input.companyId);
  await checkContacts(ctx, input.contactIds);
  await assertEligibleOwner(ctx, 'deals:write', ownerId);
  const row = await withTransaction(async (session) => {
    const [doc] = await DealModel.create(
      [
        {
          title: input.title,
          amount: input.amount,
          stage: input.stage,
          companyId: input.companyId,
          contactIds: input.contactIds,
          ownerId,
          expectedCloseOn: input.expectedCloseOn,
          lastActivityAt: now,
          stageChangedAt: now,
          position: await endOfColumn(input.stage, session),
          searchTokens: tokensOf(input.title),
        },
      ],
      { session },
    );
    const created = doc!.toObject() as DealRow;
    const summary = `Created in ${STAGE_LABEL[created.stage]} at ${formatPesos(created.amount)}`;
    await recordDeal(ctx, 'DEAL_CREATED', created, summary, { stage: created.stage }, session);
    return created;
  });
  return mapDeal(ctx, row, now);
}
