/**
 * The duplicate key of a company name: NFKC, lowercase, punctuation dropped, spaces collapsed.
 * "Ayala Land, Inc." and "ayala land inc" collide (COMPANY_NAME_TAKEN).
 */
export function companyNameNorm(name: string): string {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}
