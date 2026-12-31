import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';

import { createApp } from './app.js';
import { makeSession, makeUser } from './test/factories/users.js';
import { FIXTURE_RESOLVERS, FIXTURE_SDL, NOTE_ID } from './test/fixtures/sdl.js';
import { newClient, RELAXED_LIMITS, useTestApp } from './test/harness.js';
import { signedInAs } from './test/session.js';

const { app } = useTestApp();
const post = () => request(app()).post('/graphql').set('x-crm-client', 'web');
const fixtureQuery: Record<string, unknown> = { ...FIXTURE_RESOLVERS.Query };
delete fixtureQuery.health;
const fixture = {
  typeDefs: FIXTURE_SDL,
  modules: [
    { name: 'fixture', permissions: [], resolvers: { ...FIXTURE_RESOLVERS, Query: fixtureQuery } },
  ],
  limits: RELAXED_LIMITS,
  logError: () => {},
};

describe('Query.health', () => {
  it('answers ok', async () => {
    const res = await post().send({ query: '{ health }' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { health: 'ok' } });
  });

  it('sends helmet headers and no x-powered-by', async () => {
    const res = await post().send({ query: '{ health }' });
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    expect(res.headers['strict-transport-security']).toBeDefined();
  });
});

describe('CSRF and request limits', () => {
  it('refuses a request without the x-crm-client header', async () => {
    const res = await request(app()).post('/graphql').send({ query: '{ health }' });
    expect(res.status).toBe(403);
    expect(res.body.errors[0].extensions.code).toBe('FORBIDDEN');
  });

  it('refuses a foreign Origin and accepts the configured one', async () => {
    const foreign = await post()
      .set('Origin', 'https://evil.example')
      .send({ query: '{ health }' });
    expect(foreign.status).toBe(403);
    const own = await post().set('Origin', 'https://crm.test').send({ query: '{ health }' });
    expect(own.body).toEqual({ data: { health: 'ok' } });
  });

  it('refuses GET, form posts and batched operations', async () => {
    const get = await request(app()).get('/graphql?query=%7Bhealth%7D').set('x-crm-client', 'web');
    expect(get.status).toBe(405);
    const form = await post().type('form').send({ query: '{ health }' });
    expect(form.status).toBe(415);
    const batch = await post().send([{ query: '{ health }' }, { query: '{ health }' }]);
    expect(batch.status).toBe(400);
  });

  it('refuses a JSON body over 100 KB and malformed JSON', async () => {
    const big = await post().send({
      query: '{ health }',
      variables: { pad: 'x'.repeat(101 * 1024) },
    });
    expect(big.status).toBe(413);
    expect(big.body.errors[0].extensions.code).toBe('VALIDATION_ERROR');
    const broken = await post().set('Content-Type', 'application/json').send('{"query": ');
    expect(broken.status).toBe(400);
    expect(broken.body.errors).toEqual([
      {
        message: 'The request body is not valid JSON.',
        extensions: { code: 'VALIDATION_ERROR' },
      },
    ]);
  });

  it('accepts a query 8 levels deep and refuses 9', async () => {
    // The schema itself is shallow, so the documents use made-up fields: the depth rule runs
    // on the document and reports alongside the unknown-field errors.
    const eight = '{ a { b { c { d { e { f { g { h } } } } } } } }';
    const nine = '{ a { b { c { d { e { f { g { h { i } } } } } } } } }';
    const atLimit = await post().send({ query: eight });
    const messages = atLimit.body.errors.map((e: { message: string }) => e.message);
    expect(messages.some((m: string) => /nested \d+ levels/.test(m))).toBe(false);
    const over = await post().send({ query: nine });
    expect(over.status).toBe(400);
    expect(over.body.errors.map((e: { message: string }) => e.message).join(' ')).toMatch(
      /nested 9 levels deep; the limit is 8/,
    );
  });
});

describe('error contract', () => {
  it('an AppError carries code and requestId and is HTTP 200', async () => {
    const { client } = await signedInAs(app(), 'SUPER_ADMIN');
    const res = await client.gql('{ account(id: "000000000000000000000000") { id } }');
    expect(res.status).toBe(200);
    expect(res.errors[0]).toMatchObject({
      path: ['account'],
      extensions: { code: 'NOT_FOUND' },
    });
    expect(res.errors[0]?.extensions.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.errors[0]?.extensions.stacktrace).toBeUndefined();
  });

  it('a missing permission is FORBIDDEN; a validation failure lists fields', async () => {
    const viewer = await signedInAs(app(), 'VIEWER');
    expect((await viewer.client.gql('{ accounts { total } }')).code).toBe('FORBIDDEN');
    const res = await newClient(app()).gql(
      'mutation { signIn(input: { email: "", password: "" }) { stage } }',
    );
    expect(res.code).toBe('VALIDATION_ERROR');
    expect(res.errors[0]?.extensions.fields).toEqual([
      { path: 'input.email', rule: 'required', message: 'Required.' },
      { path: 'input.password', rule: 'required', message: 'Required.' },
    ]);
  });

  it('an unexpected error leaves the server as INTERNAL_ERROR with no detail', async () => {
    const fixtureApp = await createApp(fixture);
    const rep = await makeUser();
    const client = newClient(fixtureApp);
    client.cookie = (await makeSession(rep.id)).token;
    const res = await client.gql('{ boom }');
    expect(res.code).toBe('INTERNAL_ERROR');
    expect(res.errors).toEqual([
      {
        message: 'Something went wrong on the server.',
        path: ['boom'],
        locations: [{ line: 1, column: 3 }],
        extensions: { code: 'INTERNAL_ERROR', requestId: expect.any(String) },
      },
    ]);
  });
});

describe('audit is fail-closed', () => {
  it('when the audit insert fails, the record is not returned (INTERNAL_ERROR)', async () => {
    const failing = { insert: async () => Promise.reject(new Error('audit_events down')) };
    const broken = await createApp({ ...fixture, audit: failing });
    const working = await createApp(fixture);
    // The fixture's note field needs users:read, an admin key.
    const admin = await makeUser({ roleKey: 'SUPPORT_ADMIN' });
    const query = `{ note(id: "${NOTE_ID}") { id text } }`;

    const ok = newClient(working);
    ok.cookie = (await makeSession(admin.id)).token;
    const served = await ok.gql<{ note: { id: string } }>(query);
    expect(served.data?.note.id).toBe(NOTE_ID);

    const refused = newClient(broken);
    refused.cookie = ok.cookie;
    const res = await refused.gql(query);
    expect(res.code).toBe('INTERNAL_ERROR');
    expect(res.data).toBeNull();
    expect(res.errors.map((e) => e.message)).toEqual(['Something went wrong on the server.']);
  });
});

describe('rate limits', () => {
  it('@limit(AUTH): the 11th sign-in attempt in a minute from one IP is RATE_LIMITED', async () => {
    const limited = await createApp({
      limits: { global: RELAXED_LIMITS.global },
      logError: () => {},
    });
    const client = newClient(limited);
    const attempt = (n: number) =>
      client.gql(
        'mutation ($e: String!) { signIn(input: { email: $e, password: "x" }) { stage } }',
        {
          e: `walang.tao${n}@crm.local`,
        },
      );
    for (let n = 1; n <= 10; n += 1) expect((await attempt(n)).code).toBe('INVALID_CREDENTIALS');
    const eleventh = await attempt(11);
    expect(eleventh.code).toBe('RATE_LIMITED');
    expect(eleventh.errors[0]?.extensions.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('all of /graphql is limited per IP with HTTP 429 and Retry-After', async () => {
    const limited = await createApp({ limits: { global: { points: 3, duration: 60 } } });
    const call = () =>
      request(limited).post('/graphql').set('x-crm-client', 'web').send({ query: '{ health }' });
    for (let n = 0; n < 3; n += 1) expect((await call()).status).toBe(200);
    const fourth = await call();
    expect(fourth.status).toBe(429);
    expect(Number(fourth.headers['retry-after'])).toBeGreaterThan(0);
    expect(fourth.body.errors[0].extensions.code).toBe('RATE_LIMITED');
  });
});

describe('serving the built client (CLIENT_DIST)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'crm-client-'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>CRM</title>');
  writeFileSync(join(dir, 'app.js'), 'console.log("crm")');
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('serves assets, falls back to index.html for client routes, leaves /graphql alone', async () => {
    const withClient = await createApp({ clientDist: dir, limits: RELAXED_LIMITS });
    const asset = await request(withClient).get('/app.js');
    expect(asset.text).toContain('crm');
    for (const path of ['/', '/contacts/64d000000000000000000001/timeline', '/sign-in']) {
      const page = await request(withClient).get(path);
      expect(page.status).toBe(200);
      expect(page.text).toContain('<title>CRM</title>');
    }
    expect((await request(withClient).get('/graphql')).status).toBe(405);
    const api = await request(withClient)
      .post('/graphql')
      .set('x-crm-client', 'web')
      .send({ query: '{ health }' });
    expect(api.body).toEqual({ data: { health: 'ok' } });
  });

  it('refuses to boot when CLIENT_DIST has no index.html', async () => {
    await expect(createApp({ clientDist: join(dir, 'missing') })).rejects.toThrow(
      /has no index\.html/,
    );
  });

  it('serves no pages when CLIENT_DIST is not set', async () => {
    expect((await request(app()).get('/sign-in')).status).toBe(404);
  });
});
