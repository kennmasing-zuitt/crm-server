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

export const scalarResolvers = { DateTime: DateTimeScalar, Date: DateScalar };
