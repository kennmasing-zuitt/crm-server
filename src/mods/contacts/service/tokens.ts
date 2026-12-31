import {
  foldText,
  prefixClauses,
  queryWords,
  uniqueTokens,
  wordTokens,
} from '../../companies/index.js';

const PHONE_QUERY = /^\+?[\d\s()-]{2,}$/;

/** Phone search forms of an E.164 number: +639171234567 -> 639171234567, 09171234567, 9171234567. */
function phoneTokens(phone: string | null | undefined): string[] {
  if (!phone) return [];
  const digits = phone.replace(/\D/g, '');
  const national = digits.startsWith('63') ? digits.slice(2) : null;
  return national ? [digits, `0${national}`, national] : [digits];
}

/** Name parts, the email (whole and its local part) and phone forms, folded to lowercase. */
export function contactTokens(fields: {
  name: { given: string; middle?: string | null; family: string };
  email?: string | null;
  phone?: string | null;
}): string[] {
  const { given, middle, family } = fields.name;
  const email = fields.email ? foldText(fields.email) : null;
  return uniqueTokens([
    ...wordTokens([given, middle, family].filter(Boolean).join(' ')),
    ...(email ? [email, email.split('@')[0]!] : []),
    ...phoneTokens(fields.phone),
  ]);
}

/** The prefix filter of q: a phone-shaped q matches by digits, otherwise by words. */
export function contactQueryClauses(q: string): Record<string, unknown>[] {
  if (PHONE_QUERY.test(q.trim())) {
    const digits = q.replace(/\D/g, '');
    if (digits.length >= 2) return prefixClauses([digits]);
  }
  return prefixClauses(queryWords(q));
}
