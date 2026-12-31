import type { PortCaller } from '../../../core/module.js';
import { sumCentavos } from '../../../shared/money.js';
import { addDays, isCalendarDate, manilaDate, manilaInstant } from '../../../shared/time/manila.js';
import type { DateRange, DealStats, ForecastRow } from '../deals.port.js';
import { DealModel, type DealStage, OPEN_STAGES } from '../db/deal.model.js';
import { askedScope, type PipelineScope } from './scope.js';

/** [start 00:00 Manila, the day after end 00:00 Manila) as instants; null for a bad range. */
function instants(range: DateRange): { from: Date; to: Date } | null {
  if (!isCalendarDate(range.start) || !isCalendarDate(range.end)) return null;
  if (range.start > range.end) return null;
  return { from: manilaInstant(range.start), to: manilaInstant(addDays(range.end, 1)) };
}

interface Row {
  _id: unknown;
  amount: number;
  stage: DealStage;
  expectedCloseOn?: string | null;
  closedAt?: Date | null;
}

/**
 * Forecast input under the asked scope of forecast:read (wider than the caller's own =
 * FORBIDDEN): open deals with expectedCloseOn in the range, plus WON deals whose closedAt falls
 * in the range (Manila calendar). LOST deals never. Ordered by id, so a recompute is stable.
 */
export async function forecastRows(
  ctx: PortCaller,
  range: DateRange,
  scope: PipelineScope,
): Promise<ForecastRow[]> {
  const owners = await askedScope(ctx, 'forecast:read', scope);
  const window = instants(range);
  if (!window) return [];
  const rows = await DealModel.find({
    ...owners,
    $or: [
      {
        stage: { $in: [...OPEN_STAGES] },
        expectedCloseOn: { $gte: range.start, $lte: range.end },
      },
      { stage: 'WON', closedAt: { $gte: window.from, $lt: window.to } },
    ],
  })
    .sort({ _id: 1 })
    .select('amount stage expectedCloseOn closedAt')
    .lean<Row[]>();
  return rows.map((row) => ({
    id: String(row._id),
    amount: row.amount,
    stage: row.stage,
    expectedCloseOn: row.expectedCloseOn ?? null,
    closedOn: row.closedAt ? manilaDate(row.closedAt) : null,
  }));
}

/** Company-wide counts for trends: won revenue and count by closedAt, created by createdAt. */
export async function stats(range: DateRange): Promise<DealStats> {
  const window = instants(range);
  if (!window) return { wonRevenue: 0, created: 0, won: 0 };
  const [won, created] = await Promise.all([
    DealModel.find({ stage: 'WON', closedAt: { $gte: window.from, $lt: window.to } })
      .select('amount')
      .lean<Array<{ amount: number }>>(),
    DealModel.countDocuments({ createdAt: { $gte: window.from, $lt: window.to } }),
  ]);
  return {
    wonRevenue: sumCentavos(won.map((row) => row.amount)),
    created,
    won: won.length,
  };
}
