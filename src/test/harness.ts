import { randomBytes } from 'node:crypto';

import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll } from 'vitest';

import { type AppOptions, createApp } from '../app.js';
import { env } from '../core/config/env.js';
import { connectDb, disconnectDb } from '../core/db/connect.js';
import type { LimitConfig } from '../core/graphql/limits.js';
import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from '../core/http/security.js';
import { SESSION_COOKIE } from '../core/http/sessionCookie.js';
import { totpAt } from '../shared/crypto/totp.js';

/** Limits no test reaches by accident. A rate-limit test passes its own `limits`. */
export const RELAXED_LIMITS: LimitConfig = {
  global: { points: 100000, duration: 60 },
  authPerIp: { points: 100000, duration: 60 },
  authPerEmail: { points: 100000, duration: 60 },
  sensitivePerSession: { points: 100000, duration: 60 },
  perCall: { points: 100000, duration: 60 },
  searchPerSession: { points: 100000, duration: 60 },
  aiPerSession: { points: 100000, duration: 60 },
};

/** The database named in MONGO_URI (vitest.config.ts): every test database starts with it. */
export const testDbBase = () => new URL(env.MONGO_URI).pathname.slice(1) || 'crm_test';

/** A fresh database name for one test file or child process: <base>_<pid>_<random>. */
export const freshDbName = (tag = String(process.pid)) =>
  `${testDbBase()}_${tag}_${randomBytes(4).toString('hex')}`;

/**
 * One database per test file (<MONGO_URI database>_<pid>_<random>), created before the file's
 * tests and dropped after them: only that fresh database, never the one in the URI. Real
 * MongoDB replica set, no mocks. Call at the top of a test file.
 */
export function useTestDb(): void {
  const dbName = freshDbName();
  beforeAll(async () => {
    await connectDb({ dbName });
  });
  afterAll(async () => {
    if (mongoose.connection.name !== dbName)
      throw new Error(`refusing to drop ${mongoose.connection.name}`);
    await mongoose.connection.dropDatabase();
    await disconnectDb();
  });
}

/** useTestDb plus an app built once for the file. `app()` is valid inside tests and hooks. */
export function useTestApp(options: AppOptions = {}): { app: () => Express } {
  useTestDb();
  let app: Express | undefined;
  beforeAll(async () => {
    app = await createApp({ limits: RELAXED_LIMITS, logError: () => {}, ...options });
  });
  return {
    app: () => {
      if (!app) throw new Error('useTestApp: the app is built in beforeAll.');
      return app;
    },
  };
}

export interface GqlError {
  message: string;
  path?: (string | number)[];
  extensions: { code: string; [key: string]: unknown };
}

export interface GqlResult<T = Record<string, unknown>> {
  status: number;
  data: T | null;
  errors: GqlError[];
  /** extensions.code of the first error, or null. */
  code: string | null;
  setCookie: string[];
}

/**
 * A browser stand-in: keeps the session cookie between calls (supertest's own agent drops
 * Secure cookies over http) and sends the CSRF header.
 */
export class TestClient {
  cookie: string | null = null;
  constructor(private readonly app: Express) {}

  async gql<T = Record<string, unknown>>(
    query: string,
    variables?: Record<string, unknown>,
  ): Promise<GqlResult<T>> {
    const req = request(this.app).post('/graphql').set(CLIENT_HEADER, CLIENT_HEADER_VALUE);
    if (this.cookie) req.set('Cookie', `${SESSION_COOKIE}=${this.cookie}`);
    const res = await req.send({ query, variables });
    const header = res.headers['set-cookie'] as unknown;
    const setCookie = Array.isArray(header) ? (header as string[]) : header ? [String(header)] : [];
    for (const line of setCookie) {
      const [pair = ''] = line.split(';');
      const [name, value = ''] = pair.split('=');
      if (name === SESSION_COOKIE) this.cookie = value === '' ? null : value;
    }
    const errors: GqlError[] = res.body?.errors ?? [];
    return {
      status: res.status,
      data: res.body?.data ?? null,
      errors,
      code: errors[0]?.extensions?.code ?? null,
      setCookie,
    };
  }
}

export const newClient = (app: Express) => new TestClient(app);

/** Waits out the last seconds of a 30 s step, so a test about step offsets cannot straddle one. */
export async function awayFromStepEdge(marginMs = 3000): Promise<void> {
  const left = 30_000 - (Date.now() % 30_000);
  if (left < marginMs) await new Promise((resolve) => setTimeout(resolve, left + 50));
}

/** A well-formed code that is certainly not valid one step either side of now. */
export async function wrongCode(secret: string): Promise<string> {
  const valid = await Promise.all([-1, 0, 1].map((offset) => totpNow(secret, offset)));
  return ['000000', '111111', '222222', '333333'].find((code) => !valid.includes(code))!;
}

/** The 6-digit code for now, or for `offsetSteps` 30-second steps away. */
export const totpNow = (secret: string, offsetSteps = 0) =>
  totpAt(secret, new Date(Date.now() + offsetSteps * 30_000));
