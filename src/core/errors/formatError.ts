import { unwrapResolverError } from '@apollo/server/errors';
import type { GraphQLFormattedError } from 'graphql';

import { redactText } from '../log/logger.js';
import { AppError } from './AppError.js';

// Errors Apollo raises before a resolver runs (bad document, bad variables). They pass through
// with Apollo's own code, but never with a submitted value in the message (graft 2): variable
// coercion messages quote the value ("got invalid value \"sk-…\""), so they are rewritten.
const REQUEST_ERRORS = new Set([
  'GRAPHQL_PARSE_FAILED',
  'GRAPHQL_VALIDATION_FAILED',
  'BAD_USER_INPUT',
  'BAD_REQUEST',
  'OPERATION_RESOLUTION_FAILURE',
  'PERSISTED_QUERY_NOT_FOUND',
  'PERSISTED_QUERY_NOT_SUPPORTED',
]);

const VARIABLE = /^Variable "\$([A-Za-z_][A-Za-z0-9_]*)"/;
const AT_PATH = / at "([A-Za-z_][A-Za-z0-9_.[\]]*)"/;

/** A request-error message with every submitted value removed. */
export function maskRequestMessage(code: string, message: string): string {
  const variable = VARIABLE.exec(message)?.[1];
  if (variable) {
    if (/ was not provided\.?$/.test(message) && !message.includes('invalid value')) {
      return `Variable "$${variable}" was not provided.`;
    }
    const at = AT_PATH.exec(message)?.[1];
    return `Variable "$${variable}" has an invalid value${at ? ` at "${at}"` : ''}.`;
  }
  if (code === 'BAD_USER_INPUT') return 'An argument has an invalid value.';
  // Document literals: "Expected value of type X, found <literal>." / "cannot represent ...: <v>"
  return redactText(
    message
      .replace(/(, found ).*$/s, '$1an invalid value.')
      .replace(/(cannot represent [^:]*): .*$/s, '$1.'),
  );
}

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
    return { ...base, message: maskRequestMessage(code, formatted.message), extensions: { code } };
  }
  return {
    ...base,
    message: 'Something went wrong on the server.',
    extensions: { code: 'INTERNAL_ERROR', requestId: null },
  };
}
