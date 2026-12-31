import type { ClientSession } from 'mongoose';

import { isDuplicateKey } from '../../../core/db/transaction.js';
import { AppError } from '../../../core/errors/AppError.js';
import { ContactModel } from '../db/contact.model.js';

const taken = (archived: boolean) => {
  const message = archived
    ? 'An archived contact already uses this email.'
    : 'Another contact already uses this email.';
  return new AppError('CONTACT_EMAIL_TAKEN', message, {
    fields: [{ path: 'input.email', rule: 'taken', message }],
  });
};

/**
 * CONTACT_EMAIL_TAKEN when another contact has the email. The unique index covers archived
 * contacts too (frozen model), so the message says when the holder is archived.
 */
export async function assertEmailFree(
  email: string | undefined,
  exceptId: string | null,
  session: ClientSession,
): Promise<void> {
  if (!email) return;
  const clash = await ContactModel.findOne({
    email,
    ...(exceptId ? { _id: { $ne: exceptId } } : {}),
  })
    .select('archived')
    .session(session)
    .lean();
  if (clash) throw taken(clash.archived);
}

/** A unique-index race the pre-check missed becomes the same CONTACT_EMAIL_TAKEN. */
export function emailTakenOr(error: unknown): unknown {
  return isDuplicateKey(error, 'email') ? taken(false) : error;
}
