import type { ClientSession } from 'mongoose';

import type { PortCaller, RequestContext, TimelineMetaValue } from '../../../core/module.js';
import type { DealRow } from '../dto/deal.map.js';
import type { DealStage } from '../db/deal.model.js';
import { timelineRefs } from './links.js';

/** What a deals mutation needs of the request: port reads plus the timeline writer. */
export type WriteCtx = PortCaller & Pick<RequestContext, 'timeline'>;

export const STAGE_LABEL: Record<DealStage, string> = {
  LEAD: 'Lead',
  QUALIFIED: 'Qualified',
  PROPOSAL: 'Proposal',
  NEGOTIATION: 'Negotiation',
  WON: 'Won',
  LOST: 'Lost',
};

export const LOST_REASON_LABEL: Record<string, string> = {
  PRICE: 'Price',
  COMPETITOR: 'Competitor',
  NO_BUDGET: 'No budget',
  NO_DECISION: 'No decision',
  TIMING: 'Timing',
  OTHER: 'Other',
};

/** The DEAL_* kinds of src/mods/timeline/kinds.ts (deals may not import timeline). */
export type DealKind =
  | 'DEAL_CREATED'
  | 'DEAL_UPDATED'
  | 'DEAL_STAGE_CHANGED'
  | 'DEAL_WON'
  | 'DEAL_LOST'
  | 'DEAL_REASSIGNED'
  | 'DEAL_FOLLOW_UP_SET'
  | 'DEAL_FOLLOW_UP_CLEARED';

/**
 * One DEAL_* entry inside the mutation's transaction, on the deal and every linked company and
 * contact. `summary` is server-written (labels and amounts, never user-typed text); meta carries
 * the keys timeline/kinds.ts names for the kind.
 */
export async function recordDeal(
  ctx: WriteCtx,
  kind: DealKind,
  row: DealRow,
  summary: string,
  meta: Record<string, TimelineMetaValue>,
  session: ClientSession,
): Promise<void> {
  const { subject, refs } = await timelineRefs(ctx, row);
  await ctx.timeline.add({ kind, subject, refs, summary, meta }, { session });
}
