import type { PortCaller, RecordProvider, RecordRefInput } from '../../core/module.js';
import type { ActivityKind, Direction } from '../../generated/graphql.js';
import type { DateRange } from '../deals/deals.port.js';

/** One item of a record's activity thread, as the AI prompt builder reads it. */
export interface ThreadItem {
  id: string;
  kind: ActivityKind;
  subject: string;
  /** Plain text, at most 5000 characters. */
  body: string;
  occurredAt: Date;
  direction: Direction | null;
}

export interface ActivityStats {
  /** EMAIL, CALL, MEETING and NOTE activities with occurredAt in the range, plus tasks done in it. */
  logged: number;
}

/**
 * What other modules may ask of activities. Frozen in slice 0; a change is a Staff PR.
 * Every method with a PortCaller applies the caller's activities:read scope (owner, or assignee
 * for tasks): an activity outside it behaves exactly like an unknown id.
 */
export interface ActivitiesPort extends RecordProvider {
  /** True only for an existing activity inside the caller's activities:read scope. */
  canRead(ctx: PortCaller, id: string): Promise<boolean>;
  /**
   * {id, title = subject} for the readable ids, in input order; others left out; [] for [] or
   * no key. At most 200 ids.
   */
  describe(ctx: PortCaller, ids: readonly string[]): Promise<Array<{ id: string; title: string }>>;
  /**
   * The newest `limit` (1-50) activities linked to `ref` that the caller may read, oldest first
   * (prompt order). The caller checks ctx.records.canRead(ref) first. [] without
   * activities:read, for an unknown ref, or when none.
   */
  threadFor(ctx: PortCaller, ref: RecordRefInput, limit: number): Promise<ThreadItem[]>;
  /** Company-wide counts for trends. Zeros when none. */
  stats(range: DateRange): Promise<ActivityStats>;
}
