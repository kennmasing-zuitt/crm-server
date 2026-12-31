import { randomInt } from 'node:crypto';

import { EFF_SHORT_WORDS } from './data/effShortWords.js';

export const TEMP_PASSWORD_WORDS = 5;
export const TEMP_PASSWORD_SEPARATOR = '-';
/** The EFF list minus words holding the separator ("yo-yo"), so a password always splits into five words. */
export const TEMP_PASSWORD_WORDLIST = EFF_SHORT_WORDS.filter(
  (w) => !w.includes(TEMP_PASSWORD_SEPARATOR),
);
export const TEMP_PASSWORD_TTL_MS = 72 * 60 * 60 * 1000;

/** Five random words from the EFF short list (about 51.7 bits), e.g. "acorn-bush-ivy-polo-tray". */
export function newTempPassword(): string {
  const words = Array.from(
    { length: TEMP_PASSWORD_WORDS },
    () => TEMP_PASSWORD_WORDLIST[randomInt(TEMP_PASSWORD_WORDLIST.length)]!,
  );
  return words.join(TEMP_PASSWORD_SEPARATOR);
}

export const tempPasswordExpiry = (now = new Date()) =>
  new Date(now.getTime() + TEMP_PASSWORD_TTL_MS);
