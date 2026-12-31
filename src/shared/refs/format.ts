/** TCK extends Linea's APT=1 / ENC=2 / LAB=3 checked-reference convention. */
export type RefKind = 'TCK';
export const TYPE_DIGIT = { TCK: '4' } as const;
export const MAX_REF_SEQUENCE = 9_999_999;

/** Luhn check digit over kind digit + two-digit year + seven-digit sequence (not cryptography). */
function luhnDigit(digits: string): number {
  let sum = 0;
  [...digits].reverse().forEach((ch, index) => {
    let n = Number(ch);
    if (index % 2 === 0) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  });
  return (10 - (sum % 10)) % 10;
}

export function buildRef(kind: RefKind, year: number, sequence: number): string {
  if (kind !== 'TCK') throw new Error('Unsupported reference kind.');
  if (!Number.isInteger(year) || year < 0 || year > 9999)
    throw new Error('Invalid reference year.');
  if (!Number.isInteger(sequence) || sequence < 1 || sequence > MAX_REF_SEQUENCE) {
    throw new Error(`Reference sequence must be in 1..${MAX_REF_SEQUENCE}.`);
  }
  const yy = String(year % 100).padStart(2, '0');
  const seq = String(sequence).padStart(7, '0');
  return `${kind}-${yy}-${seq}-${luhnDigit(`${TYPE_DIGIT[kind]}${yy}${seq}`)}`;
}
