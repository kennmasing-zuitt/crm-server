import type { DealStage } from '../../../generated/graphql.js';
import { percentOf, sumCentavos } from '../../../shared/money.js';
import { type ForecastRow, OPEN_STAGES, STAGE_PROBABILITY } from '../../deals/index.js';
import { inRange, type PeriodRange } from './periods.js';

export interface StageTotals {
  stage: DealStage;
  probability: number;
  count: number;
  total: number;
  weighted: number;
}

export interface MonthTotals {
  month: string;
  weighted: number;
  won: number;
  openTotal: number;
}

export interface ForecastTotals {
  weighted: number;
  won: number;
  openTotal: number;
  byStage: StageTotals[];
  byMonth: MonthTotals[];
}

const isOpen = (stage: DealStage) => (OPEN_STAGES as readonly string[]).includes(stage);

/** One open deal's weight: round(amount × p(stage) / 100), half away from zero, per deal. */
export const weightOf = (row: Pick<ForecastRow, 'amount' | 'stage'>) =>
  percentOf(row.amount, STAGE_PROBABILITY[row.stage]);

/**
 * The forecast (plan C section 6), pure. Open deals count when expectedCloseOn is in the period;
 * WON deals count when closedOn is in the period; LOST deals and anything outside the period are
 * ignored even if the port returns them. Integer centavos: each deal is rounded, then summed.
 * byStage lists LEAD..NEGOTIATION; byMonth has one row per month of the period, keyed by
 * expectedCloseOn (open) or closedOn (won).
 */
export function forecastOf(all: readonly ForecastRow[], period: PeriodRange): ForecastTotals {
  const seen = new Set<string>();
  // A deal counts once even if a port returned it twice.
  const rows = all.filter((row) => !seen.has(row.id) && Boolean(seen.add(row.id)));
  const open = rows.filter((row) => isOpen(row.stage) && inRange(row.expectedCloseOn, period));
  const won = rows.filter((row) => row.stage === 'WON' && inRange(row.closedOn, period));

  const byStage = OPEN_STAGES.map((stage): StageTotals => {
    const of = open.filter((row) => row.stage === stage);
    return {
      stage,
      probability: STAGE_PROBABILITY[stage],
      count: of.length,
      total: sumCentavos(of.map((row) => row.amount)),
      weighted: sumCentavos(of.map(weightOf)),
    };
  });

  const byMonth = period.months.map((month): MonthTotals => {
    const openIn = open.filter((row) => row.expectedCloseOn!.startsWith(month));
    return {
      month,
      weighted: sumCentavos(openIn.map(weightOf)),
      won: sumCentavos(
        won.filter((row) => row.closedOn!.startsWith(month)).map((row) => row.amount),
      ),
      openTotal: sumCentavos(openIn.map((row) => row.amount)),
    };
  });

  return {
    weighted: sumCentavos(byStage.map((stage) => stage.weighted)),
    won: sumCentavos(won.map((row) => row.amount)),
    openTotal: sumCentavos(byStage.map((stage) => stage.total)),
    byStage,
    byMonth,
  };
}
