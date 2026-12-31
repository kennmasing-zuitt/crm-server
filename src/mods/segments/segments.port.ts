export interface SegmentEvaluation {
  /** Non-archived contacts matching the rule (with an email, when asked). */
  total: number;
  /** The first `limit` of them, by family name, given name, id. */
  contactIds: string[];
}

/**
 * What other modules may ask of segments. Frozen in slice 0; a change is a Staff PR.
 * Not caller-scoped: every role holding segments:read or campaigns:send reads contacts with scope A.
 */
export interface SegmentsPort {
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
