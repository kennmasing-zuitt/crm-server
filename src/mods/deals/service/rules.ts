import { percentOf } from '../../../shared/money.js';
import { DAY_MS, manilaDate } from '../../../shared/time/manila.js';
import { type DealStage, OPEN_STAGES, STAGE_PROBABILITY, STALE_DAYS } from '../db/deal.model.js';

// Read-time rules (plan C section 6, SYNTHESIS 14): nothing here is stored, so no cron is needed.
// Every function takes `now`, so tests set the clock instead of reading today's real date.

export type NextActivityState = 'OVERDUE' | 'TODAY' | 'NONE' | 'FUTURE';

export const isOpenStage = (stage: string): boolean =>
  (OPEN_STAGES as readonly string[]).includes(stage);

export const probabilityOf = (stage: DealStage): number => STAGE_PROBABILITY[stage];

/** round(amount × p / 100) in integer centavos, half away from zero (shared money helper). */
export const weightedOf = (amount: number, stage: DealStage): number =>
  percentOf(amount, probabilityOf(stage));

/** lastActivityAt strictly before this instant = stale (7 days without a customer touch). */
export const staleBefore = (now: Date): Date => new Date(now.getTime() - STALE_DAYS * DAY_MS);

export function isStale(stage: DealStage, lastActivityAt: Date, now: Date): boolean {
  return isOpenStage(stage) && lastActivityAt.getTime() < staleBefore(now).getTime();
}

/** followUpOn is today or earlier (Manila) on an open deal. */
export function isFollowUpDue(
  stage: DealStage,
  followUpOn: string | null | undefined,
  now: Date,
): boolean {
  return isOpenStage(stage) && !!followUpOn && followUpOn <= manilaDate(now);
}

/**
 * Pipedrive's indicator: the earliest open-task due date or follow-up date against today in
 * Manila. Closed deals and deals with nothing scheduled: NONE with at = null.
 */
export function nextActivityOf(
  deal: {
    stage: DealStage;
    followUpOn?: string | null;
    openTasks?: ReadonlyArray<{ dueOn: string }> | null;
  },
  now: Date,
): { state: NextActivityState; at: string | null } {
  if (!isOpenStage(deal.stage)) return { state: 'NONE', at: null };
  const dates = (deal.openTasks ?? []).map((task) => task.dueOn);
  if (deal.followUpOn) dates.push(deal.followUpOn);
  if (!dates.length) return { state: 'NONE', at: null };
  const at = dates.reduce((min, date) => (date < min ? date : min));
  const today = manilaDate(now);
  const state = at < today ? 'OVERDUE' : at === today ? 'TODAY' : 'FUTURE';
  return { state, at };
}
