import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { SESSION_COOKIE } from '../../../core/http/sessionCookie.js';
import type { RoleKey } from '../../roles/index.js';
import { makeSession, makeUser } from '../../../test/factories/users.js';
import { useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs } from '../../../test/session.js';
import { aiKeyRouter } from '../http/route.js';
import { heldCount, peekKey } from '../service/keyStore.js';
import { canaryKey, keyApp, postKey } from './helpers.js';

// Built at runtime so no key-shaped literal sits in the source (secret scanners flag those).
const FAKE_KEY = ['sk', 'fake', 'abcdefghijklmnopqrstuvwx'].join('-');

// POST /ai/key and /ai/key/clear through the real context builder (sessions, stages and
// permissions from the auth module and the test database), and the session hooks that forget.
type Audited = { action: string; outcome: string; reason?: string; meta?: Record<string, unknown> };
const audited: Audited[] = [];
const { app } = useTestApp();
let routes: express.Express;
const keyRoutes = () =>
  (routes ??= keyApp({ audit: { insert: async (r) => void audited.push(r) } }));

const STATUS = '{ aiStatus { available provider model } }';
const VALID = () => ({ provider: 'OPENAI', key: canaryKey().key });

describe('POST /ai/key', () => {
  it('stores the key for this session and answers the status only', async () => {
    const me = await signedInAs(app(), 'SALES_REP');
    const { key, secret } = canaryKey();
    const res = await postKey(keyRoutes(), me.client.cookie, { provider: 'ANTHROPIC', key });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      status: { available: true, provider: 'ANTHROPIC', model: 'claude-haiku-4-5' },
    });
    expect(res.text.includes(secret)).toBe(false);
    expect(peekKey(me.sessionId)?.key.reveal()).toBe(key);
    const status = await gqlAs(me, STATUS);
    expect(status.data).toEqual({
      aiStatus: { available: true, provider: 'ANTHROPIC', model: 'claude-haiku-4-5' },
    });
  });

  it('takes an allow-listed model; another session of the same person has no key', async () => {
    const me = await signedInAs(app(), 'MARKETING');
    const res = await postKey(keyRoutes(), me.client.cookie, {
      provider: 'GEMINI',
      key: canaryKey('AIza').key,
      model: 'gemini-2.5-flash-lite',
    });
    expect(res.body.status.model).toBe('gemini-2.5-flash-lite');
    const other = await makeSession(me.user.id);
    expect(peekKey(other.id)).toBeUndefined();
  });

  it.each([
    [{ provider: 'MISTRAL', key: FAKE_KEY }, 'provider', 'invalid'],
    [{ provider: 'OPENAI' }, 'key', 'required'],
    [{ provider: 'OPENAI', key: 'short' }, 'key', 'invalid'],
    [{ provider: 'OPENAI', key: 'sk-has a space-0123456789' }, 'key', 'invalid'],
    [{ provider: 'OPENAI', key: `sk-${'x'.repeat(400)}` }, 'key', 'invalid'],
    [{ provider: 'OPENAI', key: FAKE_KEY, model: 'gpt-9' }, 'model', 'invalid'],
    [{ provider: 'OPENAI', key: FAKE_KEY, url: 'https://x' }, 'body', 'invalid'],
  ])('refuses %j: VALIDATION_ERROR on %s (%s), nothing stored', async (body, path, rule) => {
    const me = await signedInAs(app(), 'SALES_MANAGER');
    const res = await postKey(keyRoutes(), me.client.cookie, body);
    expect(res.status).toBe(400);
    expect(res.body.errors[0].extensions.code).toBe('VALIDATION_ERROR');
    const fields = res.body.errors[0].extensions.fields as Array<{ path: string; rule: string }>;
    expect(fields.map((f) => [f.path, f.rule])).toContainEqual([path, rule]);
    expect(peekKey(me.sessionId)).toBeUndefined();
    // No message quotes what was sent.
    const key = (body as { key?: string }).key;
    if (key) expect(fields.some((f) => JSON.stringify(f).includes(key))).toBe(false);
  });

  it('signed out: 401 UNAUTHENTICATED', async () => {
    const res = await postKey(keyRoutes(), null, VALID());
    expect(res.status).toBe(401);
    expect(res.body.errors[0].extensions.code).toBe('UNAUTHENTICATED');
  });

  it('a session still at the TOTP step: 403 WRONG_STAGE, nothing stored', async () => {
    const user = await makeUser({ roleKey: 'SALES_REP' });
    const session = await makeSession(user.id, { stage: 'TOTP_CHALLENGE' });
    const res = await postKey(keyRoutes(), session.token, VALID());
    expect(res.status).toBe(403);
    expect(res.body.errors[0].extensions.code).toBe('WRONG_STAGE');
    expect(peekKey(session.id)).toBeUndefined();
  });

  it.each(['VIEWER', 'SUPPORT_ADMIN'] as RoleKey[])(
    '%s holds no ai:use: 403 FORBIDDEN, audited DENIED, nothing stored',
    async (role) => {
      const me = await signedInAs(app(), role);
      audited.length = 0;
      const res = await postKey(keyRoutes(), me.client.cookie, VALID());
      expect(res.status).toBe(403);
      expect(res.body.errors[0].extensions.code).toBe('FORBIDDEN');
      expect(audited.map((a) => [a.action, a.outcome, a.reason, a.meta?.key])).toEqual([
        ['security.denied-permission', 'DENIED', 'PERMISSION', 'ai:use'],
      ]);
      expect(peekKey(me.sessionId)).toBeUndefined();
    },
  );

  it('without the CSRF header: 403 before the body is read', async () => {
    const me = await signedInAs(app(), 'SALES_REP');
    const res = await request(keyRoutes())
      .post('/ai/key')
      .set('Content-Type', 'application/json')
      .set('Cookie', `${SESSION_COOKIE}=${me.client.cookie}`)
      .send(JSON.stringify(VALID()));
    expect(res.status).toBe(403);
    expect(peekKey(me.sessionId)).toBeUndefined();
  });

  it('a body over 4 KB: 413', async () => {
    const me = await signedInAs(app(), 'SALES_REP');
    const res = await postKey(keyRoutes(), me.client.cookie, {
      provider: 'OPENAI',
      key: `sk-${'a'.repeat(5000)}`,
    });
    expect(res.status).toBe(413);
  });
});

describe('POST /ai/key/clear and the session hooks', () => {
  it('clear forgets the key and answers available false', async () => {
    const me = await signedInAs(app(), 'SALES_REP');
    await postKey(keyRoutes(), me.client.cookie, VALID());
    const res = await postKey(keyRoutes(), me.client.cookie, {}, '/ai/key/clear');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: { available: false, provider: null, model: null } });
    expect(peekKey(me.sessionId)).toBeUndefined();
  });

  it('sign-out forgets the key (auth runs ai forget)', async () => {
    const me = await signedInAs(app(), 'SUPPORT_AGENT');
    await postKey(keyRoutes(), me.client.cookie, VALID());
    expect(peekKey(me.sessionId)).toBeDefined();
    const res = await gqlAs(me, 'mutation { signOut }');
    expect(res.errors).toEqual([]);
    expect(peekKey(me.sessionId)).toBeUndefined();
  });

  it('sign-out everywhere forgets the keys of every session of the person', async () => {
    const me = await signedInAs(app(), 'REGULAR_ADMIN');
    const second = await makeSession(me.user.id);
    await postKey(keyRoutes(), me.client.cookie, VALID());
    await postKey(keyRoutes(), second.token, VALID());
    await gqlAs(me, 'mutation { signOutEverywhere }');
    expect(peekKey(me.sessionId)).toBeUndefined();
    expect(peekKey(second.id)).toBeUndefined();
  });

  it('an idle session seen again is ended, and its key forgotten', async () => {
    const me = await signedInAs(app(), 'SALES_REP');
    await postKey(keyRoutes(), me.client.cookie, VALID());
    // Straight to the collection: ai may not import auth's model (module boundaries).
    await mongoose.connection
      .collection('sessions')
      .updateOne(
        { _id: new mongoose.Types.ObjectId(me.sessionId) },
        { $set: { lastSeenAt: new Date(Date.now() - 9 * 60 * 60_000) } },
      );
    const res = await gqlAs(me, STATUS);
    expect(res.code).toBe('UNAUTHENTICATED');
    expect(peekKey(me.sessionId)).toBeUndefined();
  });
});

describe('the router app.ts mounts today (no request context yet)', () => {
  it('refuses with 500 INTERNAL_ERROR and stores nothing', async () => {
    const bare = express();
    bare.use(express.json());
    bare.use(aiKeyRouter);
    const me = await signedInAs(app(), 'SALES_REP');
    const before = heldCount();
    const res = await postKey(bare, me.client.cookie, VALID());
    expect(res.status).toBe(500);
    expect(res.body.errors[0].extensions.code).toBe('INTERNAL_ERROR');
    expect(heldCount()).toBe(before);
  });
});
