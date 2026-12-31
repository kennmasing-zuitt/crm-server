import { randomBytes } from 'node:crypto';

import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../app.js';
import { bodyErrors } from '../core/http/security.js';
import { FIXTURE_RESOLVERS, FIXTURE_SDL } from './fixtures/sdl.js';
import { RELAXED_LIMITS, useTestDb } from './harness.js';

// Graft 2: a secret planted in a request body, a variable and a thrown error never comes back in
// a response and never reaches stdout/stderr. The canary has the shape of a provider key.
useTestDb();
const SECRET = randomBytes(12).toString('hex');
const CANARY = `«canary»sk-${SECRET}`;
let output: string[] = [];

beforeEach(() => {
  output = [];
  const keep = (...parts: unknown[]) => {
    output.push(parts.map((p) => (typeof p === 'string' ? p : String(p))).join(' '));
    return true;
  };
  for (const method of ['log', 'error', 'warn', 'info', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation(keep);
  }
  vi.spyOn(process.stdout, 'write').mockImplementation(keep as never);
  vi.spyOn(process.stderr, 'write').mockImplementation(keep as never);
});
afterEach(() => {
  vi.restoreAllMocks();
});

// The random part alone must not appear either (a partial mask is still a leak).
const leaked = () => output.filter((line) => line.includes(SECRET));

const fixtureApp = () =>
  createApp({
    typeDefs: `${FIXTURE_SDL}\nextend type Query { leak(n: Int): String! @auth(requires: "public") }`,
    modules: [
      {
        name: 'fixture',
        permissions: [],
        resolvers: {
          ...FIXTURE_RESOLVERS,
          Query: {
            ...Object.fromEntries(
              Object.entries(FIXTURE_RESOLVERS.Query).filter(([field]) => field !== 'health'),
            ),
            leak: () => {
              throw new Error(`provider said: bad key ${CANARY}`);
            },
          },
        },
      },
    ],
    limits: RELAXED_LIMITS,
  });
const post = (app: express.Express) =>
  request(app).post('/graphql').set('x-crm-client', 'web').set('Content-Type', 'application/json');

describe('the canary never leaks', () => {
  it('a malformed body: refused without echo, nothing logged', async () => {
    const app = await fixtureApp();
    const res = await post(app).send(`{"query": "{ health }", "variables": {"k": "${CANARY}"`);
    expect(res.status).toBe(400);
    expect(res.text.includes(SECRET)).toBe(false);
    expect(leaked()).toEqual([]);
  });

  it('a bad variable: the coercion message is masked (no submitted value)', async () => {
    const app = await fixtureApp();
    const res = await post(app).send({
      query: 'query ($n: Int) { leak(n: $n) }',
      variables: { n: CANARY },
    });
    expect(res.body.errors[0].extensions.code).toBe('BAD_USER_INPUT');
    expect(res.body.errors[0].message).toBe('Variable "$n" has an invalid value.');
    expect(res.text.includes(SECRET)).toBe(false);
    expect(leaked()).toEqual([]);
  });

  it('a thrown error that quotes the key: INTERNAL_ERROR to the client, redacted in the log', async () => {
    const app = await fixtureApp();
    const res = await post(app).send({ query: '{ leak }' });
    expect(res.body.errors[0].extensions.code).toBe('INTERNAL_ERROR');
    expect(res.text.includes(SECRET)).toBe(false);
    expect(output.some((line) => line.includes('resolver failed'))).toBe(true);
    expect(leaked()).toEqual([]);
  });

  it('an error carrying the raw body (body-parser attaches `body`) is logged by type only', async () => {
    const app = express();
    app.post('/x', (_req, _res, next) => {
      next(
        Object.assign(new Error(`Unexpected token in ${CANARY}`), {
          type: 'entity.verify.failed',
          body: `{"key":"${CANARY}"}`,
          status: 403,
        }),
      );
    });
    app.use(bodyErrors);
    const res = await request(app).post('/x').send({});
    expect(res.status).toBe(500);
    expect(res.text.includes(SECRET)).toBe(false);
    expect(output.some((line) => line.includes('entity.verify.failed'))).toBe(true);
    expect(leaked()).toEqual([]);
  });
});
