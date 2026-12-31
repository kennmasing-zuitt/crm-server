import type { ErrorCode } from './codes.js';

export interface FieldIssue {
  /** Dotted path from the resolver arguments, e.g. "input.reason". */
  path: string;
  /** Machine name of the broken rule, e.g. "too_long". */
  rule: string;
  message: string;
}

export interface ErrorExtra {
  /** Only with VALIDATION_ERROR. */
  fields?: FieldIssue[];
  /** Only with RATE_LIMITED, ACCOUNT_LOCKED, TOTP_LOCKED. */
  retryAfterSeconds?: number;
  /** Only with VERSION_CONFLICT. */
  currentVersion?: number;
}

/** The one error class that reaches the client. `message` must be safe to show. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly extra: ErrorExtra;
  /** Set by the guard so a report can be matched to a server log line. */
  requestId?: string;
  /** Server-side only, never sent: this failure was the one that locked the account. */
  lockedNow?: boolean;

  constructor(code: ErrorCode, message: string, extra: ErrorExtra = {}) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.extra = extra;
  }
}

export const notFound = (what: string) => new AppError('NOT_FOUND', `${what} not found.`);

export const notImplemented = (field: string) =>
  new AppError('NOT_IMPLEMENTED', `${field} is not available yet.`);

export function retryAfter(until: Date, now = new Date()): number {
  return Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 1000));
}
