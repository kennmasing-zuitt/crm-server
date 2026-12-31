import type { ClientSession } from 'mongoose';

/** One message for the outbox. The stub adapter stores it as HELD and never sends it. */
export interface OutboundMessage {
  /** Lowercased address, at most 254 characters. */
  to: string;
  toContactId?: string;
  /** At most 160 characters. */
  subject: string;
  /** Plain text, at most 10000 characters. */
  bodyText: string;
  /** CAMPAIGN: id = campaign id; CSAT: id = ticket id. */
  source: { kind: 'CAMPAIGN' | 'CSAT'; id: string };
}

/**
 * The mail port (DECISIONS row 5). Its only adapter, `stub`, writes outbox_messages with status
 * HELD and never contacts a mail server. Frozen in slice 0; a change is a Staff PR.
 */
export interface MailPort {
  /**
   * Stores every message inside the caller's transaction and returns their ids in input order.
   * [] for []. Rejects (and so aborts the caller's transaction) when a message breaks a limit.
   */
  send(
    messages: readonly OutboundMessage[],
    options: { session: ClientSession },
  ): Promise<string[]>;
}
