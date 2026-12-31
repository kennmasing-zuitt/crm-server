import type {
  PortCaller,
  RecordProvider,
  SearchProvider,
  TimelineHook,
} from '../../core/module.js';
import type { CompanyFieldTest } from '../companies/companies.port.js';

export type { CompanyFieldTest };

/** A contact that can receive mail (campaign snapshots). */
export interface ContactEmail {
  contactId: string;
  email: string;
  /** Display name, e.g. "Maria Santos". */
  name: string;
}

/**
 * A Mongo filter over `contacts` fields, built only by segments' whitelisted compiler
 * (segments/service/compile.ts): never $where, $expr or a regex from raw input.
 */
export type ContactSegmentFilter = Readonly<Record<string, unknown>>;

export interface SegmentQueryOptions {
  /** How many ids to return (sorted by family, given name, id). 0 = count only. */
  limit: number;
  /** Only contacts that have an email (campaign recipients). */
  withEmail?: boolean;
}

/**
 * What other modules may ask of contacts. Frozen in slice 0; a change is a Staff PR.
 * Every method with a PortCaller applies the caller's contacts:read scope (plan C section 4):
 * a contact outside it behaves exactly like an unknown id.
 */
export interface ContactsPort extends RecordProvider {
  /**
   * True only when the contact exists (archived included) and is inside the caller's
   * contacts:read scope. false for an unknown or malformed id, out of scope, or no key.
   */
  canRead(ctx: PortCaller, id: string): Promise<boolean>;
  /**
   * {id, title = display name} for the readable ids, in input order. Unknown, malformed and
   * out-of-scope ids are left out; [] for [] or no key. At most 200 ids.
   */
  describe(ctx: PortCaller, ids: readonly string[]): Promise<Array<{ id: string; title: string }>>;
  /**
   * Search provider: non-archived contacts in scope whose name, email or phone starts with q.
   * At most `first` hits (≤8), subtitle = company name or email; [] without contacts:read.
   */
  search: SearchProvider;
  /**
   * Segment evaluation, NOT caller-scoped (segments:read roles all hold contacts:read A).
   * Non-archived contacts matching `filter`: total count and the first `limit` ids.
   * {total: 0, ids: []} when none match.
   */
  segmentQuery(
    filter: ContactSegmentFilter,
    options: SegmentQueryOptions,
  ): Promise<{ total: number; ids: string[] }>;
  /**
   * Ids of non-archived companies passing one company-field test, for segments (which may not
   * import companies). [] when none.
   */
  companyIdsWhere(test: CompanyFieldTest): Promise<string[]>;
  /**
   * Mail recipients among the ids: non-archived contacts that have an email, in input order.
   * Unknown ids and contacts without an email are left out; [] for []. Not caller-scoped.
   */
  emailsFor(ids: readonly string[]): Promise<ContactEmail[]>;
  /**
   * The contact's companyId, NOT caller-scoped (archived contacts included): null for an unknown
   * or malformed id or a contact without a company. Callers check their own read access to the
   * company (tickets: openTicket's default company, the ticket seed).
   */
  companyIdOf(id: string): Promise<string | null>;
  /**
   * Timeline hook: for an entry whose kind is a customer touch (TIMELINE_KIND_INFO.activity),
   * sets lastActivityAt = entry.at on every CONTACT in entry.refs (never moves it backwards).
   * Any other kind, or no CONTACT ref: does nothing.
   */
  onTimeline: TimelineHook;
}
