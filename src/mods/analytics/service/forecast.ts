import { z } from 'zod';

import { AppError } from '../../../core/errors/AppError.js';
import type { PortCaller, Scope } from '../../../core/module.js';
import type { PipelineScope } from '../../../generated/graphql.js';
import { auditDenied } from '../../../shared/authz/scope.js';
import { manilaDate } from '../../../shared/time/manila.js';
import { dateOnly } from '../../../shared/validation/fields.js';
import { parse } from '../../../shared/validation/parse.js';
import type { DealsPort } from '../../deals/index.js';
import { forecastOf, type ForecastTotals } from './forecastOf.js';
import { periodOf } from './periods.js';

export const FORECAST_KEY = 'forecast:read';

const ForecastArgs = z.object({
  period: z.enum(['MONTH', 'QUARTER']),
  scope: z.preprocess((v) => v ?? 'MINE', z.enum(['MINE', 'TEAM', 'ALL'])),
  on: z.preprocess((v) => v ?? undefined, dateOnly.optional()),
});

const WIDTH: Record<PipelineScope, number> = { MINE: 1, TEAM: 2, ALL: 3 };
const HELD: Record<Scope, number> = { OWN: 1, TEAM: 2, ALL: 3 };

/**
 * A scope wider than the caller's forecast:read scope is FORBIDDEN (audited DENIED, reason
 * SCOPE), as deals:read is for the pipeline: a rep may ask MINE only, a manager MINE or TEAM.
 */
async function checkScope(ctx: PortCaller, scope: PipelineScope): Promise<void> {
  const held = ctx.scopes.get(FORECAST_KEY);
  if (held && WIDTH[scope] <= HELD[held]) return;
  await auditDenied(ctx, held ? 'SCOPE' : 'PERMISSION', { key: FORECAST_KEY });
  throw new AppError('FORBIDDEN', 'You do not have access to this.');
}

export interface ForecastResult extends ForecastTotals {
  period: 'MONTH' | 'QUARTER';
  scope: PipelineScope;
  start: string;
  end: string;
}

/** forecast(period, scope, on): the period containing `on` (default today, Manila). */
export async function forecast(
  ctx: PortCaller,
  args: unknown,
  deals: Pick<DealsPort, 'forecastRows'>,
): Promise<ForecastResult> {
  const input = parse(ForecastArgs, args);
  await checkScope(ctx, input.scope);
  const range = periodOf(input.period, input.on ?? manilaDate());
  const rows = await deals.forecastRows(ctx, { start: range.start, end: range.end }, input.scope);
  return {
    period: input.period,
    scope: input.scope,
    start: range.start,
    end: range.end,
    ...forecastOf(rows, range),
  };
}
