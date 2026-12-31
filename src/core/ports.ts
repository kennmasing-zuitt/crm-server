import type { ClientSession } from 'mongoose';

/**
 * Cross-module types (plan C section 1, "Cross-module needs without shared-file edits"). Every
 * module may import these: they live in core, so using them never adds a module-to-module edge.
 * Frozen in slice 0; a change is a Staff PR.
 */

/** GraphQL `enum RecordType` (src/core/graphql/base.graphql). */
export const RECORD_TYPES = [
  'CONTACT',
  'COMPANY',
  'DEAL',
  'ACTIVITY',
  'TICKET',
  'CAMPAIGN',
  'SEGMENT',
] as const;
export type RecordType = (typeof RECORD_TYPES)[number];

export const isRecordType = (value: unknown): value is RecordType =>
  typeof value === 'string' && (RECORD_TYPES as readonly string[]).includes(value);

/** GraphQL `input RecordRefInput`: a pointer to one record. */
export interface RecordRefInput {
  type: RecordType;
  id: string;
}

/** GraphQL `type RecordRef`: a pointer plus a display title (1-120 characters). */
export interface RecordRef extends RecordRefInput {
  title: string;
}

/** Scope of a permission key for the caller (plan C section 4): all, my team's, my own. */
export type Scope = 'ALL' | 'TEAM' | 'OWN';

/** Flat values only: ids, counts, field names, enum values. Never a body, a name or free text. */
export type TimelineMetaValue = string | number | boolean | null | readonly string[];

/**
 * One timeline entry as a module writes it through ctx.timeline.add (plan C section 2).
 * The actor comes from the session; `at` defaults to now.
 */
export interface TimelineEntryInput {
  /** A TimelineKind (src/mods/timeline/kinds.ts, contract/timeline-kinds.json). Checked at insert. */
  kind: string;
  /** The record the action was done to. Added to `refs` when missing there. */
  subject: RecordRef;
  /** Every linked record (1-15 with the subject); the entry shows on each one's timeline. */
  refs: readonly RecordRef[];
  /** Server-written one-line summary, at most 200 characters. Never user-typed body text. */
  summary: string;
  /** At most 1 KB as JSON. */
  meta?: Readonly<Record<string, TimelineMetaValue>>;
  at?: Date;
}

/** Who did it (an account): a snapshot written onto the entry. */
export interface TimelineActor {
  id: string;
  name: string;
}

/** The actor of a public, signed-out action: no account id, only a name. */
export interface SystemActor {
  id: null;
  name: string;
}

/**
 * The actor of a customer's own signed-out action (answering a CSAT survey): no account id, the
 * name "Customer" (DECISIONS 19). Only ctx.customerTimeline writes as this actor.
 */
export const CUSTOMER_ACTOR: Readonly<SystemActor> = Object.freeze({ id: null, name: 'Customer' });

/** A stored entry, as timeline hooks and readers receive it. */
export interface TimelineEntry extends Required<Omit<TimelineEntryInput, 'meta'>> {
  id: string;
  /** Null when the system actor wrote it (CUSTOMER_ACTOR). */
  actorId: string | null;
  actorName: string;
  meta: Readonly<Record<string, TimelineMetaValue>>;
}

export interface WriteOptions {
  /** The caller's transaction: the entry commits or aborts with the domain write. */
  session: ClientSession;
}

/** ctx.timeline: the only way a module writes a timeline entry. */
export interface TimelineWriter {
  /** Inserts inside `session`, then runs every timeline hook inside the same session. */
  add(entry: TimelineEntryInput, options: WriteOptions): Promise<TimelineEntry>;
  /** Bulk form (campaign sends: one entry per recipient). Hooks run once per entry. */
  addMany(entries: readonly TimelineEntryInput[], options: WriteOptions): Promise<number>;
}

/** ctx.records: read access and titles for any record, through its module's port. */
export interface RecordAccess {
  /** True only when the caller may read the record under its own scope. Unknown id = false. */
  canRead(ref: RecordRefInput): Promise<boolean>;
  /** Titles for the refs the caller may read, in input order; others are left out. */
  describe(refs: readonly RecordRefInput[]): Promise<RecordRef[]>;
}

/** One search hit (search(q) fan-out, src/compose/searchProviders.ts). */
export interface SearchHit {
  type: RecordType;
  id: string;
  title: string;
  /** One quiet line under the title, e.g. the company of a contact. Null when none. */
  subtitle: string | null;
}

/** ctx.search: the search(q) fan-out over src/compose/searchProviders.ts (search module). */
export type SearchFanOut = (
  q: string,
  types: readonly RecordType[] | null,
  first: number,
) => Promise<SearchHit[]>;
