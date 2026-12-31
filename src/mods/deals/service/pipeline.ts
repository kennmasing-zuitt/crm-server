import type { PortCaller } from '../../../core/module.js';
import type { Pipeline, PipelineColumn } from '../../../generated/graphql.js';
import { sumCentavos } from '../../../shared/money.js';
import { manilaDate, manilaInstant } from '../../../shared/time/manila.js';
import { DealModel, type DealStage, OPEN_STAGES } from '../db/deal.model.js';
import { type DealRow, mapDeals } from '../dto/deal.map.js';
import { probabilityOf, weightedOf } from './rules.js';
import { askedScope, type PipelineScope } from './scope.js';

/** Cards per column (the SDL: "by position; at most 200"). Totals always cover every deal. */
export const COLUMN_CARDS = 200;

const CLOSED_STAGES = ['WON', 'LOST'] as const;

/** [start, end) of the Manila calendar quarter holding `now`, as instants. */
export function manilaQuarter(now: Date): { start: Date; end: Date } {
  const [y, m] = manilaDate(now).split('-').map(Number) as [number, number];
  const first = Math.floor((m - 1) / 3) * 3 + 1;
  const date = (year: number, month: number) => `${year}-${String(month).padStart(2, '0')}-01`;
  const next = first + 3 > 12 ? date(y + 1, 1) : date(y, first + 3);
  return { start: manilaInstant(date(y, first)), end: manilaInstant(next) };
}

function column(
  stage: DealStage,
  rows: ReadonlyArray<{ amount: number }>,
  deals: PipelineColumn['deals'],
) {
  return {
    stage,
    probability: probabilityOf(stage),
    count: rows.length,
    total: sumCentavos(rows.map((row) => row.amount)),
    weighted: sumCentavos(rows.map((row) => weightedOf(row.amount, stage))),
    deals,
  };
}

/**
 * The WON and LOST columns (DECISIONS 20): deals of the scope closed in this Manila quarter.
 * Totals cover all of them; cards are the 200 most recently closed (closedAt, then id).
 */
async function closedColumns(ctx: PortCaller, owners: Record<string, unknown>, now: Date) {
  const { start, end } = manilaQuarter(now);
  const closedAt = { $gte: start, $lt: end };
  const amounts = await DealModel.find({ ...owners, stage: { $in: [...CLOSED_STAGES] }, closedAt })
    .select('stage amount')
    .lean<Array<{ stage: DealStage; amount: number }>>();
  const cards = await Promise.all(
    CLOSED_STAGES.map((stage) =>
      DealModel.find({ ...owners, stage, closedAt })
        .sort({ closedAt: -1, _id: -1 })
        .limit(COLUMN_CARDS)
        .lean<DealRow[]>(),
    ),
  );
  const mapped = await mapDeals(ctx, cards.flat(), now);
  const won = cards[0]!.length;
  return CLOSED_STAGES.map((stage, i) =>
    column(
      stage,
      amounts.filter((row) => row.stage === stage),
      i === 0 ? mapped.slice(0, won) : mapped.slice(won),
    ),
  );
}

/**
 * pipeline(scope): the four open columns in stage order. count / total / weighted cover every
 * deal of the column in scope (weighted rounded per deal, then summed); `deals` holds the first
 * 200 by board position; `closed` adds WON and LOST for this Manila quarter. Asking wider than
 * the caller's deals:read scope is FORBIDDEN.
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
    const deals = mapped.slice(offset, offset + cards[i]!.length);
    offset += cards[i]!.length;
    return column(
      stage,
      amounts.filter((row) => row.stage === stage),
      deals,
    );
  });
  return { scope, columns, closed: await closedColumns(ctx, owners, now) };
}
