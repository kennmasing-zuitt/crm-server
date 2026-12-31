import { RateLimiterMemory, RateLimiterRes } from 'rate-limiter-flexible';

import { AppError } from '../errors/AppError.js';
import type { RequestContext } from './context.js';
import type { FieldRule } from './rules.js';

export interface Window {
  points: number;
  /** Seconds. */
  duration: number;
}

export interface LimitConfig {
  /** Every /graphql request, per IP. */
  global: Window;
  /** @limit(bucket: AUTH), per IP. */
  authPerIp: Window;
  /** @limit(bucket: AUTH) on calls that carry input.email, per email. */
  authPerEmail: Window;
  /** @limit(bucket: SENSITIVE), per session. */
  sensitivePerSession: Window;
}

export const DEFAULT_LIMITS: LimitConfig = {
  global: { points: 600, duration: 60 },
  authPerIp: { points: 10, duration: 60 },
  authPerEmail: { points: 20, duration: 15 * 60 },
  sensitivePerSession: { points: 10, duration: 60 },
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

/** In-memory limiters: one process on one host. Built per app so tests do not share counters. */
export function createLimiters(overrides: Partial<LimitConfig> = {}): Limiters {
  const config = { ...DEFAULT_LIMITS, ...overrides };
  const global = new RateLimiterMemory({ keyPrefix: 'global', ...config.global });
  const authIp = new RateLimiterMemory({ keyPrefix: 'auth-ip', ...config.authPerIp });
  const authEmail = new RateLimiterMemory({ keyPrefix: 'auth-email', ...config.authPerEmail });
  const sensitive = new RateLimiterMemory({ keyPrefix: 'sens', ...config.sensitivePerSession });

  const refuse = (seconds: number) =>
    new AppError('RATE_LIMITED', 'Too many attempts. Try again later.', {
      retryAfterSeconds: seconds,
    });

  return {
    consumeGlobal: (ip) => take(global, ip),
    async consume(rule, ctx, args) {
      if (rule.limit === 'AUTH') {
        const waits = [await take(authIp, ctx.ip)];
        const email = emailOf(args);
        if (email) waits.push(await take(authEmail, email));
        const wait = Math.max(...waits.map((w) => w ?? 0));
        if (wait > 0) throw refuse(wait);
      } else if (rule.limit === 'SENSITIVE') {
        const wait = await take(sensitive, ctx.session?.id ?? `ip:${ctx.ip}`);
        if (wait) throw refuse(wait);
      }
    },
  };
}
