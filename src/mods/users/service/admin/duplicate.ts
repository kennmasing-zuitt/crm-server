import { isDuplicateKey } from '../../../../core/db/transaction.js';
import { AppError } from '../../../../core/errors/AppError.js';

export const emailTaken = () =>
  new AppError('EMAIL_TAKEN', 'An account with this email already exists.');

/** A unique-index violation as the error the client knows; anything else unchanged. */
export function mapDuplicate(error: unknown): unknown {
  if (isDuplicateKey(error)) return emailTaken();
  return error;
}
