import { AppError } from '../../../core/errors/AppError.js';
import { normalizePassword } from '../../../shared/crypto/password.js';
import { COMMON_PASSWORDS } from '../data/commonPasswords.js';

// NIST SP 800-63B: length only, any characters including spaces, no composition rules, no
// periodic expiry. Refused: common passwords, and ones built on the email name or the product.
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;
const PRODUCT_WORDS = ['crm'];

/**
 * Every listed password is shorter than the minimum on its own, so the list is applied to what
 * people do to reach the length: the same word repeated ("passwordpassword") or a listed word
 * padded with digits and symbols ("qwerty123456!").
 */
function isCommon(lower: string): boolean {
  if (COMMON_PASSWORDS.has(lower)) return true;
  for (let size = 1; size <= lower.length / 2; size += 1) {
    if (lower.length % size !== 0) continue;
    const unit = lower.slice(0, size);
    if (unit.repeat(lower.length / size) === lower && (size < 4 || COMMON_PASSWORDS.has(unit))) {
      return true;
    }
  }
  const core = lower.replace(/^[^a-z]+|[^a-z]+$/g, '');
  return core.length >= 6 && core.length < lower.length && COMMON_PASSWORDS.has(core);
}

const weak = (message: string) => new AppError('WEAK_PASSWORD', message);

/** Throws WEAK_PASSWORD with the reason; returns nothing when the password is acceptable. */
export function assertPasswordAllowed(password: string, email: string): void {
  const normalized = normalizePassword(password);
  const length = [...normalized].length;
  if (length < PASSWORD_MIN) throw weak(`Use at least ${PASSWORD_MIN} characters.`);
  if (length > PASSWORD_MAX) throw weak(`Use at most ${PASSWORD_MAX} characters.`);
  const lower = normalized.toLowerCase();
  if (isCommon(lower)) throw weak('This password is too common.');
  const localPart = email.split('@')[0]?.toLowerCase() ?? '';
  if (localPart.length >= 3 && lower.includes(localPart)) {
    throw weak('The password must not contain your email name.');
  }
  if (PRODUCT_WORDS.some((word) => lower.includes(word))) {
    throw weak('The password must not contain the name of this system.');
  }
}
