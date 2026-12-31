import type { PortCaller } from '../../../core/module.js';
import type { Pipeline, PipelineColumn } from '../../../generated/graphql.js';
import { sumCentavos } from '../../../shared/money.js';
import { DealModel, type DealStage, OPEN_STAGES } from '../db/deal.model.js';
import { type DealRow, mapDeals } from '../dto/deal.map.js';
import { probabilityOf, weightedOf } from './rules.js';
import { askedScope, type PipelineScope } from './scope.js';

/** Cards per column (the SDL: "by position; at most 200"). Totals always cover every deal. */
export const COLUMN_CARDS = 200;

/**
 * pipeline(scope): the four open columns in stage order. count / total / weighted cover every
 * deal of the column in scope (weighted rounded per deal, then summed); `deals` holds the first
 * 200 by board position. Asking wider than the caller's deals:read scope is FORBIDDEN.
 */
export async function pipeline(
  ctx: PortCaller,
  scope: PipelineScope,
  now = new Date(),
): Promise<Pipeline> {
  const owners = await askedScope(ctx, 'deals:read', scope);
  const amounts = await DealModel.find({ ...owners, stage: { $in: [...OPEN_STAGES] } })
    .select('stage amount')
    .lean<Array<{ stage: DealStage; amount: number }>>();
  const cards = await Promise.all(
    OPEN_STAGES.map((stage) =>
      DealModel.find({ ...owners, stage })
        .sort({ position: 1, _id: 1 })
        .limit(COLUMN_CARDS)
        .lean<DealRow[]>(),
    ),
  );
  // One mapping pass for the whole board: three lookups, not three per column.
  const mapped = await mapDeals(ctx, cards.flat(), now);
  let offset = 0;
  const columns = OPEN_STAGES.map((stage, i): PipelineColumn => {
    const inColumn = amounts.filter((row) => row.stage === stage);
    const deals = mapped.slice(offset, offset + cards[i]!.length);
    offset += cards[i]!.length;
    return {
      stage,
      probability: probabilityOf(stage),
      count: inColumn.length,
      total: sumCentavos(inColumn.map((row) => row.amount)),
      weighted: sumCentavos(inColumn.map((row) => weightedOf(row.amount, stage))),
      deals,
    };
  });
  return { scope, columns };
}
