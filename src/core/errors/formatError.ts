import { unwrapResolverError } from '@apollo/server/errors';
import type { GraphQLFormattedError } from 'graphql';

import { AppError } from './AppError.js';

// Errors Apollo raises before a resolver runs (bad document, bad variables). Their messages
// describe the request, not the server, so they pass through with Apollo's own code.
const REQUEST_ERRORS = new Set([
  'GRAPHQL_PARSE_FAILED',
  'GRAPHQL_VALIDATION_FAILED',
  'BAD_USER_INPUT',
  'BAD_REQUEST',
  'OPERATION_RESOLUTION_FAILURE',
  'PERSISTED_QUERY_NOT_FOUND',
  'PERSISTED_QUERY_NOT_SUPPORTED',
]);

/** AppError passes through; anything else becomes INTERNAL_ERROR with a generic message. */
export function formatError(
  formatted: GraphQLFormattedError,
  error: unknown,
): GraphQLFormattedError {
  const original = unwrapResolverError(error);
  const base = { locations: formatted.locations, path: formatted.path };
  if (original instanceof AppError) {
    return {
      ...base,
      message: original.message,
      extensions: { code: original.code, ...original.extra, requestId: original.requestId ?? null },
    };
  }
  const code = formatted.extensions?.code;
  if (typeof code === 'string' && REQUEST_ERRORS.has(code)) {
    return { ...base, message: formatted.message, extensions: { code } };
  }
  return {
    ...base,
    message: 'Something went wrong on the server.',
    extensions: { code: 'INTERNAL_ERROR', requestId: null },
  };
}
