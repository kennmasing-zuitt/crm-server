import { Types } from 'mongoose';

import { AppError } from '../../../core/errors/AppError.js';
import { toFieldIssues } from '../../../shared/validation/parse.js';
import { OutboxMessageModel } from '../db/outboxMessage.model.js';
import { OutboundIn } from '../dto/outbox.zod.js';
import type { MailPort } from '../mail.port.js';

/**
 * The only mail adapter (DECISIONS row 5): inserts every message into outbox_messages as HELD
 * inside the caller's transaction and never contacts a mail server. A message that breaks a
 * limit rejects the whole batch (and so aborts the caller's transaction); nothing is stored.
 */
export const stubAdapter: MailPort = {
  async send(messages, { session }) {
    if (!messages.length) return [];
    const rows = messages.map((message, index) => {
      const parsed = OutboundIn.safeParse(message);
      if (!parsed.success) {
        throw new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
          fields: toFieldIssues(parsed.error).map((f) => ({
            ...f,
            path: `messages.${index}.${f.path}`,
          })),
        });
      }
      const m = parsed.data;
      return {
        _id: new Types.ObjectId(),
        to: m.to,
        ...(m.toContactId ? { toContactId: new Types.ObjectId(m.toContactId) } : {}),
        subject: m.subject,
        bodyText: m.bodyText,
        source: { kind: m.source.kind, id: new Types.ObjectId(m.source.id) },
        status: 'HELD' as const,
      };
    });
    await OutboxMessageModel.insertMany(rows, { session, ordered: true });
    return rows.map((row) => String(row._id));
  },
};
