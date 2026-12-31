/**
 * Money is integer centavos, PHP only (plan C section 2, SYNTHESIS graft 10). Never a float
 * peso amount in storage, in GraphQL (scalar Centavos) or in sums. Convert at the edges only.
 */
export type Centavos = number;

/** Same bound as the GraphQL Centavos scalar: 10^13 centavos = PHP 100 billion. */
export const MAX_CENTAVOS = 10_000_000_000_000;

export const isCentavos = (value: unknown): value is Centavos =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= MAX_CENTAVOS;

/**
 * A typed peso amount ('1,250.50', '₱ 99', '0.5') to centavos, or null when it is not a valid
 * amount (more than 2 decimals, negative, over the bound). String math: no float rounding.
 */
export function parsePesos(input: string): Centavos | null {
  const clean = input
    .trim()
    .replace(/^₱\s*/, '')
    .replace(/,(?=\d{3}(\D|$))/g, '');
  const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(clean);
  if (!match) return null;
  const value = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return isCentavos(value) ? value : null;
}

const PESO = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** 125050 -> '₱1,250.50'. Display only. */
export function formatPesos(centavos: Centavos): string {
  const whole = Math.trunc(centavos / 100);
  const cents = Math.abs(centavos % 100);
  // Intl on the whole part only, so no float ever carries the centavos.
  return PESO.format(whole).replace(/\.00$/, `.${String(cents).padStart(2, '0')}`);
}

/** Sum of integer centavos; throws on a non-integer (a float peso slipped in). */
export function sumCentavos(values: readonly Centavos[]): Centavos {
  let total = 0;
  for (const value of values) {
    if (!Number.isSafeInteger(value)) throw new Error('sumCentavos: not whole centavos.');
    total += value;
  }
  return total;
}

/**
 * `percent` % of an amount, rounded to the nearest centavo (half away from zero). The forecast
 * weights each deal with this, then sums: round per deal, then sum (plan C analytics).
 */
export function percentOf(centavos: Centavos, percent: number): Centavos {
  const exact = (centavos * percent) / 100;
  return Math.sign(exact) * Math.round(Math.abs(exact));
}
