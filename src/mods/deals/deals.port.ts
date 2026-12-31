import type {
  PortCaller,
  RecordProvider,
  SearchProvider,
  TimelineHook,
} from '../../core/module.js';
import type { Deal, DealStage, PipelineScope } from '../../generated/graphql.js';

/** Inclusive range of Manila calendar dates, 'YYYY-MM-DD'. */
export interface DateRange {
  start: string;
  end: string;
}

/** What the forecast needs of one deal (analytics recomputes nothing else from deals). */
export interface ForecastRow {
  id: string;
  /** Integer centavos. */
  amount: number;
  stage: DealStage;
  /** 'YYYY-MM-DD' or null. */
  expectedCloseOn: string | null;
  /** Manila calendar date of closedAt, or null while open. */
  closedOn: string | null;
}

export interface DealStats {
  /** Σ amount (centavos) of deals that moved to WON with closedAt in the range. */
  wonRevenue: number;
  /** Deals created in the range. */
  created: number;
  /** Deals that moved to WON with closedAt in the range. */
  won: number;
}

/**
 * What other modules may ask of deals. Frozen in slice 0; a change is a Staff PR.
 * Every method with a PortCaller applies the caller's deals:read scope: a deal outside it
 * behaves exactly like an unknown id. Dates are Manila business dates (shared time helpers).
 */
export interface DealsPort extends RecordProvider {
  /** True only for an existing deal inside the caller's deals:read scope; false otherwise. */
  canRead(ctx: PortCaller, id: string): Promise<boolean>;
  /**
   * {id, title = deal title} for the readable ids, in input order; unknown, malformed and
   * out-of-scope ids are left out; [] for [] or no key. At most 200 ids.
   */
  describe(ctx: PortCaller, ids: readonly string[]): Promise<Array<{ id: string; title: string }>>;
  /**
   * Search provider: deals in scope whose title word starts with q, at most `first` (≤8),
   * subtitle = company name; [] without deals:read.
   */
  search: SearchProvider;
  /**
   * Open stale deals in the caller's scope (no customer touch for 7 days), oldest
   * lastActivityAt first, at most `limit` (default 50). [] without deals:read or when none.
   */
  staleFor(ctx: PortCaller, limit?: number): Promise<Deal[]>;
  /**
   * Open deals in the caller's scope whose followUpOn is today or earlier (Manila), earliest
   * first, at most `limit` (default 50). [] without deals:read or when none.
   */
  followUpsDue(ctx: PortCaller, limit?: number): Promise<Deal[]>;
  /**
   * Forecast input for `scope` (checked against forecast:read: a wider scope is FORBIDDEN):
   * open deals with expectedCloseOn in the range, plus WON deals closed in the range. LOST deals
   * never. [] when none.
   */
  forecastRows(ctx: PortCaller, range: DateRange, scope: PipelineScope): Promise<ForecastRow[]>;
  /** Company-wide counts for trends (analytics:read is A for every holder). Zeros when none. */
  stats(range: DateRange): Promise<DealStats>;
  /**
   * Timeline hook on every DEAL in entry.refs: a customer-touch kind sets lastActivityAt =
   * entry.at (never backwards); TASK_CREATED adds {subject.id, meta.dueOn} to openTasks,
   * ACTIVITY_UPDATED with meta.dueOn moves it, TASK_COMPLETED removes it. Other kinds, or no
   * DEAL ref: nothing.
   */
  onTimeline: TimelineHook;
}
