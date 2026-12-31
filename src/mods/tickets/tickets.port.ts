import type {
  PortCaller,
  RecordProvider,
  SearchProvider,
  TimelineHook,
} from '../../core/module.js';
import type { Ticket, TicketMessage } from '../../generated/graphql.js';

/** Inclusive range of Manila calendar dates, 'YYYY-MM-DD' (same shape as deals' DateRange). */
export interface TicketDateRange {
  start: string;
  end: string;
}

export interface TicketStats {
  /** Tickets created in the range. */
  opened: number;
  /** Tickets whose firstResponseDueAt falls in the range and has passed or been answered. */
  slaDue: number;
  /** Of slaDue, answered (first public reply) on or before firstResponseDueAt. */
  slaMet: number;
  /** CSAT responses received in the range, and the sum of their scores (1-5 each). */
  csatCount: number;
  csatSum: number;
}

/**
 * What other modules may ask of tickets. Frozen in slice 0; a change is a Staff PR.
 * Every method with a PortCaller applies the caller's tickets:read scope: a ticket outside it
 * behaves exactly like an unknown id. SLA times use Manila business hours minus PH holidays.
 */
export interface TicketsPort extends RecordProvider {
  /** True only for an existing ticket inside the caller's tickets:read scope; false otherwise. */
  canRead(ctx: PortCaller, id: string): Promise<boolean>;
  /**
   * {id, title = "TCK-… subject"} for the readable ids, in input order; others left out; [] for
   * [] or no key. At most 200 ids.
   */
  describe(ctx: PortCaller, ids: readonly string[]): Promise<Array<{ id: string; title: string }>>;
  /**
   * Search provider: tickets in scope whose ref or subject word starts with q, at most `first`
   * (≤8), subtitle = status; [] without tickets:read.
   */
  search: SearchProvider;
  /**
   * Open tickets (not RESOLVED/CLOSED) in the caller's scope, no first response yet, slaState
   * BREACHED or AT_RISK, earliest firstResponseDueAt first, at most `limit` (default 50).
   * [] without tickets:read or when none.
   */
  breachingFor(ctx: PortCaller, limit?: number): Promise<Ticket[]>;
  /**
   * The thread of a readable ticket, oldest first. The first item is the opening request:
   * `{id: ticket id, at: createdAt, author: {id: contactId, name: contact display name}, body:
   * description, public: true}` (the name is "Customer" when the caller cannot read the contact),
   * then every message oldest first (public replies and internal notes; check `public`).
   * [] for an unknown or out-of-scope ticket, or without tickets:read.
   */
  messagesFor(ctx: PortCaller, ticketId: string): Promise<TicketMessage[]>;
  /** Company-wide counts for trends. Zeros when none. */
  stats(range: TicketDateRange): Promise<TicketStats>;
  /**
   * Timeline hook: for a customer-touch kind, sets lastActivityAt = entry.at on every TICKET in
   * entry.refs (never backwards). Otherwise does nothing.
   */
  onTimeline: TimelineHook;
}
