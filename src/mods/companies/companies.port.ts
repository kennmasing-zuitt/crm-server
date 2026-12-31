import type {
  PortCaller,
  RecordProvider,
  SearchProvider,
  TimelineHook,
} from '../../core/module.js';

/** One company-field test inside a segment rule (COMPANY_INDUSTRY, COMPANY_SIZE). */
export interface CompanyFieldTest {
  field: 'industry' | 'size';
  op: 'EQ' | 'NEQ' | 'IN' | 'IS_EMPTY';
  /** Enum literals (Industry / CompanySize); [] for IS_EMPTY. */
  values: readonly string[];
}

/**
 * What other modules may ask of companies. Frozen in slice 0; a change is a Staff PR.
 * Every method with a PortCaller applies the caller's companies:read scope: a company outside it
 * behaves exactly like an unknown id.
 */
export interface CompaniesPort extends RecordProvider {
  /**
   * True only when the company exists (archived included) and is inside the caller's
   * companies:read scope. false for an unknown or malformed id, out of scope, or no key.
   */
  canRead(ctx: PortCaller, id: string): Promise<boolean>;
  /**
   * {id, title = company name} for the readable ids, in input order. Unknown, malformed and
   * out-of-scope ids are left out; [] for [] or no key. At most 200 ids.
   */
  describe(ctx: PortCaller, ids: readonly string[]): Promise<Array<{ id: string; title: string }>>;
  /**
   * Search provider: non-archived companies in scope whose name word or domain starts with q.
   * At most `first` hits (≤8), subtitle = city or domain; [] without companies:read.
   */
  search: SearchProvider;
  /**
   * Ids of non-archived companies whose `field` passes the test (EQ/IN: value in values; NEQ:
   * set and not equal; IS_EMPTY: not set). Not caller-scoped (segments). [] when none.
   */
  idsWhere(test: CompanyFieldTest): Promise<string[]>;
  /**
   * Timeline hook: for a customer-touch kind (TIMELINE_KIND_INFO.activity), sets lastActivityAt
   * = entry.at on every COMPANY in entry.refs (never backwards). Otherwise does nothing.
   */
  onTimeline: TimelineHook;
}
