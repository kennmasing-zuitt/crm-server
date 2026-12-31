import { z } from 'zod';

import { email, objectId, text } from '../../../shared/validation/fields.js';
import { OUTBOX_LIMITS, OUTBOX_SOURCE_KINDS } from '../db/outboxMessage.model.js';

export const OUTBOX_PAGE_DEFAULT = 20;
export const OUTBOX_PAGE_MAX = 50;

const nullable = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === null ? undefined : v), schema.optional());

export const OutboxArgs = z.object({
  source: nullable(z.object({ kind: z.enum(OUTBOX_SOURCE_KINDS), id: objectId })),
  cursor: nullable(z.string().max(120)),
  first: z.preprocess(
    (v) => v ?? OUTBOX_PAGE_DEFAULT,
    z.number().int().min(1).max(OUTBOX_PAGE_MAX),
  ),
});

/** One OutboundMessage as the stub adapter stores it (mail.port.ts limits). */
export const OutboundIn = z.object({
  to: email,
  toContactId: z.preprocess((v) => v ?? undefined, objectId.optional()),
  subject: text(OUTBOX_LIMITS.subject),
  bodyText: text(OUTBOX_LIMITS.bodyText),
  source: z.object({ kind: z.enum(OUTBOX_SOURCE_KINDS), id: objectId }),
});
