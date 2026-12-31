// Prefix search on deal titles (searchTokens, indexed). Accents are folded on both sides, so
// "pena" finds "Peñafrancia", and every query word must start some title word.

const MAX_TOKENS = 30;

/** Lower-case, NFC, accents removed. */
export function fold(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .normalize('NFC');
}

/** Distinct folded words of a title (letters and digits), at most 30. */
export function tokensOf(title: string): string[] {
  const words = fold(title)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return [...new Set(words)].slice(0, MAX_TOKENS);
}

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The searchTokens condition for q: each word anchored at the start of a token, escaped (never
 * a regex built from raw input). null when q has no word.
 */
export function prefixCondition(q: string): Record<string, unknown> | null {
  const words = tokensOf(q).slice(0, 5);
  if (!words.length) return null;
  return { searchTokens: { $all: words.map((word) => new RegExp(`^${escapeRegex(word)}`)) } };
}
