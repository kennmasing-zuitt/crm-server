import type { Caller } from './roles.port.js';
import { CONTACT_MASKED_ROLES, type ContactFieldRules, ROLE_KEYS } from './table.js';

export interface ContactPrivateFields {
  email?: string | null;
  phone?: string | null;
  birthDate?: string | null;
}

/** Apply to an authorized plain Contact projection, never to a Mongoose document.
 * Merge the returned fields LAST into the DTO. Search, exports and linked Contact reads must use
 * the same helper. It does not grant contacts:read or establish own/team/all record scope.
 */
export function maskContactFields(caller: Caller, fields: ContactPrivateFields) {
  const rules = contactFieldRules(caller);
  return {
    email: rules.email === 'MASK' ? maskEmail(fields.email) : (fields.email ?? null),
    phone: rules.phone === 'MASK' ? maskPhone(fields.phone) : (fields.phone ?? null),
    birthDate: rules.birthDate === 'HIDE' ? null : (fields.birthDate ?? null),
    masked: rules.email === 'MASK',
  };
}

function maskEmail(value: string | null | undefined): string | null {
  if (!value) return null;
  const match = /^([^@\s]+)@([^@\s]+)$/.exec(value);
  return match ? `${Array.from(match[1] ?? '')[0]}•••@${match[2]}` : '•••';
}

function maskPhone(value: string | null | undefined): string | null {
  if (!value) return null;
  // Keep the SDL's PH example; non-PH numbers retain only their final four digits.
  if (!/^\+[1-9]\d{6,14}$/.test(value)) return '•••';
  const prefix = value.startsWith('+63') ? '+63' : '+';
  return `${prefix}•••••${value.slice(-4)}`;
}

/** Fail closed for absent authority. This is presentation policy, not record-scope authorization. */
export function contactFieldRules(caller: Caller): ContactFieldRules {
  const masked =
    !caller.principal ||
    !ROLE_KEYS.some((key) => key === caller.principal?.roleKey) ||
    !caller.permissions.has('contacts:read') ||
    CONTACT_MASKED_ROLES.some((key) => key === caller.principal?.roleKey);
  return {
    email: masked ? 'MASK' : 'READ',
    phone: masked ? 'MASK' : 'READ',
    birthDate: masked ? 'HIDE' : 'READ',
  };
}
