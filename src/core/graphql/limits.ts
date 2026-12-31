import { RateLimiterMemory, RateLimiterRes } from 'rate-limiter-flexible';

import { AppError } from '../errors/AppError.js';
import type { RequestContext } from './context.js';
import type { FieldRule, LimitBucket } from './rules.js';

export interface Window {
  points: number;
  /** Seconds. */
  duration: number;
}

export interface LimitConfig {
  /** Every /graphql HTTP request, per IP (Express middleware). */
  global: Window;
  /**
   * Every guarded root-field call, per session (per IP when signed out). Consumed once per
   * resolver call, so ten aliases of one field cost ten points (graft 6).
   */
  perCall: Window;
  /** @limit(bucket: AUTH), per IP. */
  authPerIp: Window;
  /** @limit(bucket: AUTH) on calls that carry input.email, per email. */
  authPerEmail: Window;
  /** @limit(bucket: SENSITIVE), per session. */
  sensitivePerSession: Window;
  /** @limit(bucket: SEARCH), per session. */
  searchPerSession: Window;
  /** @limit(bucket: AI), per session. */
  aiPerSession: Window;
}

export const DEFAULT_LIMITS: LimitConfig = {
  global: { points: 600, duration: 60 },
  perCall: { points: 600, duration: 60 },
  authPerIp: { points: 10, duration: 60 },
  authPerEmail: { points: 20, duration: 15 * 60 },
  sensitivePerSession: { points: 10, duration: 60 },
  searchPerSession: { points: 60, duration: 60 },
  aiPerSession: { points: 10, duration: 60 },
};

export interface Limiters {
  /** Guard step 1. Rejects with RATE_LIMITED when the field's bucket is exhausted. */
  consume: (rule: FieldRule, ctx: RequestContext, args: unknown) => Promise<void>;
  /** For the Express middleware in front of /graphql. Returns seconds to wait, or null. */
  consumeGlobal: (ip: string) => Promise<number | null>;
}

async function take(limiter: RateLimiterMemory, key: string): Promise<number | null> {
  try {
    await limiter.consume(key);
    return null;
  } catch (rejection) {
    if (rejection instanceof RateLimiterRes) {
      return Math.max(1, Math.ceil(rejection.msBeforeNext / 1000));
    }
    throw rejection;
  }
}

function emailOf(args: unknown): string | null {
  const input = (args as { input?: { email?: unknown } } | null)?.input;
  return typeof input?.email === 'string' ? input.email.trim().toLowerCase().slice(0, 254) : null;
}

const callerKey = (ctx: RequestContext) => ctx.session?.id ?? `ip:${ctx.ip}`;

/** In-memory limiters: one process on one host. Built per app so tests do not share counters. */
export function createLimiters(overrides: Partial<LimitConfig> = {}): Limiters {
  const config = { ...DEFAULT_LIMITS, ...overrides };
  const limiter = (keyPrefix: string, window: Window) =>
    new RateLimiterMemory({ keyPrefix, ...window });
  const global = limiter('global', config.global);
  const perCall = limiter('call', config.perCall);
  const authIp = limiter('auth-ip', config.authPerIp);
  const authEmail = limiter('auth-email', config.authPerEmail);
  const perSession: Record<Exclude<LimitBucket, 'AUTH'>, RateLimiterMemory> = {
    SENSITIVE: limiter('sens', config.sensitivePerSession),
    SEARCH: limiter('search', config.searchPerSession),
    AI: limiter('ai', config.aiPerSession),
  };

  const refuse = (seconds: number) =>
    new AppError('RATE_LIMITED', 'Too many attempts. Try again later.', {
      retryAfterSeconds: seconds,
    });

  return {
    consumeGlobal: (ip) => take(global, ip),
    async consume(rule, ctx, args) {
      const waits = [await take(perCall, callerKey(ctx))];
      if (rule.limit === 'AUTH') {
        waits.push(await take(authIp, ctx.ip));
        const email = emailOf(args);
        if (email) waits.push(await take(authEmail, email));
      } else if (rule.limit) {
        waits.push(await take(perSession[rule.limit], callerKey(ctx)));
      }
      const wait = Math.max(...waits.map((w) => w ?? 0));
      if (wait > 0) throw refuse(wait);
    },
  };
}
