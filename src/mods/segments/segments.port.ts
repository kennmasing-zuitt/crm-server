import type { PortCaller, RecordProvider } from '../../core/module.js';

export interface SegmentEvaluation {
  /** Non-archived contacts matching the rule (with an email, when asked). */
  total: number;
  /** The first `limit` of them, by family name, given name, id. */
  contactIds: string[];
}

/**
 * What other modules may ask of segments. Frozen in slice 0; a change is a Staff PR.
 * evaluate is not caller-scoped: every role holding segments:read or campaigns:send reads contacts
 * with scope A. canRead/describe make SEGMENT a RecordType (DECISIONS 16): segments:read is A for
 * every holder, so the key alone decides; a caller without it sees every segment as unknown.
 */
export interface SegmentsPort extends RecordProvider {
  /** True only for an existing segment when the caller holds segments:read; false otherwise. */
  canRead(ctx: PortCaller, id: string): Promise<boolean>;
  /**
   * {id, title = segment name} for existing segments, in input order, when the caller holds
   * segments:read; unknown and malformed ids are left out; [] for [] or no key. At most 200 ids.
   */
  describe(ctx: PortCaller, ids: readonly string[]): Promise<Array<{ id: string; title: string }>>;
  /**
   * Evaluates the saved rule now through contactsPort.segmentQuery and stores lastCount /
   * lastEvaluatedAt. null for an unknown or malformed segment id. limit defaults to 5001 (one
   * over the campaign cap, so a caller can tell "more than 5000").
   */
  evaluate(
    segmentId: string,
    options?: { limit?: number; withEmail?: boolean },
  ): Promise<SegmentEvaluation | null>;
}
