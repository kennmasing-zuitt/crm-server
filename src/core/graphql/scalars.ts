import { GraphQLError, GraphQLScalarType, Kind } from 'graphql';

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

function toInstant(value: unknown): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date;
  }
  throw new GraphQLError('DateTime must be an ISO-8601 instant, e.g. 2026-12-24T08:00:00.000Z.');
}

function toDateOnly(value: unknown): string {
  const match = typeof value === 'string' ? DATE_ONLY.exec(value) : null;
  if (match) {
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCMonth() === month - 1 && date.getUTCDate() === day) return value as string;
  }
  throw new GraphQLError('Date must be a calendar date, YYYY-MM-DD.');
}

/** ISO-8601 instant, UTC. Resolvers return and receive `Date`. */
export const DateTimeScalar = new GraphQLScalarType<Date, string>({
  name: 'DateTime',
  description: 'ISO-8601 instant, UTC',
  serialize: (value) => toInstant(value).toISOString(),
  parseValue: toInstant,
  parseLiteral: (ast) => toInstant(ast.kind === Kind.STRING ? ast.value : null),
});

/** Calendar date YYYY-MM-DD. Resolvers return and receive the string. */
export const DateScalar = new GraphQLScalarType<string, string>({
  name: 'Date',
  description: 'Calendar date YYYY-MM-DD',
  serialize: toDateOnly,
  parseValue: toDateOnly,
  parseLiteral: (ast) => toDateOnly(ast.kind === Kind.STRING ? ast.value : null),
});

/** Largest amount a Centavos value may hold: 10^13 centavos = PHP 100 billion. */
export const MAX_CENTAVOS = 10_000_000_000_000;

function toCentavos(value: unknown): number {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
    if (value <= MAX_CENTAVOS) return value;
  }
  throw new GraphQLError('Centavos must be a whole number of centavos from 0 to 10^13.');
}

/** Integer centavos, PHP. Resolvers return and receive `number` (never a float peso amount). */
export const CentavosScalar = new GraphQLScalarType<number, number>({
  name: 'Centavos',
  description: 'Money: integer centavos, PHP only, 0..10^13',
  serialize: toCentavos,
  parseValue: toCentavos,
  parseLiteral: (ast) => toCentavos(ast.kind === Kind.INT ? Number(ast.value) : null),
});

export const scalarResolvers = {
  DateTime: DateTimeScalar,
  Date: DateScalar,
  Centavos: CentavosScalar,
};
