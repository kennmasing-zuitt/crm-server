// Search text helpers, shared with contacts (same owner, s-people) through the companies index.

/** Lowercase, NFKD with combining marks removed: "Peña" and "pena" fold to the same token. */
export function foldText(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

export const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The words of a search (folded, at most 5). */
export function queryWords(q: string): string[] {
  return foldText(q).split(/\s+/).filter(Boolean).slice(0, 5);
}

/**
 * Every word must be the prefix of one stored token: an anchored, escaped regex per word (it uses
 * the searchTokens index and never carries raw input as a pattern).
 */
export function prefixClauses(words: readonly string[]): Record<string, unknown>[] {
  return words.map((word) => ({ searchTokens: { $regex: `^${escapeRegExp(word)}` } }));
}

/** Folded word tokens of free text: letters and digits only, plus the folded whole word. */
export function wordTokens(value: string | null | undefined): string[] {
  if (!value) return [];
  const words = foldText(value).split(/\s+/).filter(Boolean);
  const bare = words.map((word) => word.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean);
  return [...words, ...bare];
}

export const uniqueTokens = (tokens: readonly string[]) => [...new Set(tokens)].slice(0, 60);
