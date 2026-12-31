import { randomBytes } from 'node:crypto';

import mongoose from 'mongoose';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RecordProvider } from '../../../core/module.js';
import { modules } from '../../index.js';
import { useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs } from '../../../test/session.js';
import { aiResolvers } from '../resolvers/index.js';
import { keyApp, postKey, stubFetch } from './helpers.js';

// LESSONS 39 / plan C section 6: a planted key goes through every AI path (set, bad input,
// malformed body, provider refusals whose bodies echo it, network failures quoting it, success,
// clear) and is then looked for in stdout/stderr, every HTTP response and every Mongo document.
// The key has no known secret shape, so the redacting logger cannot hide a leak: it must simply
// never be written.
const SECRET = randomBytes(16).toString('hex');
const KEY = `canary${SECRET}`;
const TICKET = '64d0000000000000000000a1';
const tickets: RecordProvider = {
  canRead: async (_ctx, id) => id === TICKET,
  describe: async (_ctx, ids) => ids.map((id) => ({ id, title: 'TCK-26-0000001-4 Login' })),
};
const at = new Date('2026-12-28T01:30:00.000Z');
const resolvers = aiResolvers({
  activities: { threadFor: async () => [] },
  tickets: {
    messagesFor: async () => [
      { id: 'm1', at, author: { id: 'c', name: 'Jose Reyes' }, body: 'Help po.', public: true },
    ],
  },
});
const options = {
  modules: modules.map((mod) => (mod.name === 'ai' ? { ...mod, resolvers } : mod)),
  records: { TICKET: tickets },
};
const { app } = useTestApp(options);

let output: string[] = [];
const responses: string[] = [];
beforeEach(() => {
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
  vi.unstubAllGlobals();
});

const DRAFT = `mutation ($ref: RecordRefInput!) { draftReply(ref: $ref) { text } }`;
const SUMMARY = `mutation ($ref: RecordRefInput!) { summarizeRecord(ref: $ref) { text } }`;
const ref = { type: 'TICKET', id: TICKET };

/** Every document of every collection in the test database, as text. */
async function everyDocument(): Promise<string> {
  const db = mongoose.connection.db!;
  const texts: string[] = [];
  for (const { name } of await db.listCollections().toArray()) {
    for (const doc of await db.collection(name).find().toArray()) texts.push(JSON.stringify(doc));
  }
  return texts.join('\n');
}

describe('the planted AI key never leaks', () => {
  it('through every path: absent from output, responses and Mongo; only in the header', async () => {
    output = [];
    const routes = keyApp(options);
    const me = await signedInAs(app(), 'SUPPORT_AGENT');
    const remember = (text: string) => responses.push(text);
    const set = async () =>
      remember((await postKey(routes, me.client.cookie, { provider: 'OPENAI', key: KEY })).text);

    // Bad input that quotes the key, and a malformed body holding it.
    remember(
      (await postKey(routes, me.client.cookie, { provider: 'OPENAI', key: `${KEY} x` })).text,
    );
    remember((await postKey(routes, me.client.cookie, { provider: 'NOPE', key: KEY })).text);
    remember((await postKey(routes, me.client.cookie, `{"provider":"OPENAI","key":"${KEY}"`)).text);

    // Provider refusals whose bodies echo the key.
    await set();
    const seen = stubFetch(() => ({ status: 401, body: { error: { message: `Bad key ${KEY}` } } }));
    remember(JSON.stringify(await gqlAs(me, DRAFT, { ref })));
    await set();
    stubFetch(() => ({ status: 500, body: `<html>${KEY}</html>` }));
    remember(JSON.stringify(await gqlAs(me, SUMMARY, { ref })));
    stubFetch(() => ({ status: 429, body: { error: KEY } }));
    remember(JSON.stringify(await gqlAs(me, DRAFT, { ref })));

    // A network failure whose message quotes the key.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError(`connect failed for ${KEY}`);
      }),
    );
    remember(JSON.stringify(await gqlAs(me, DRAFT, { ref })));

    // Success, status, clear.
    const ok = stubFetch(() => ({
      status: 200,
      body: { choices: [{ message: { content: 'Salamat po.' } }] },
    }));
    remember(JSON.stringify(await gqlAs(me, DRAFT, { ref })));
    remember(JSON.stringify(await gqlAs(me, '{ aiStatus { available provider model } }')));
    remember((await postKey(routes, me.client.cookie, {}, '/ai/key/clear')).text);

    // The provider saw it in the Authorization header and nowhere else.
    for (const call of [...seen.calls, ...ok.calls]) {
      expect(call.headers.authorization).toBe(`Bearer ${KEY}`);
      expect(call.url.includes(SECRET)).toBe(false);
      expect(call.body.includes(SECRET)).toBe(false);
    }
    expect(ok.calls).toHaveLength(1);
    expect(responses.some((text) => text.includes('Salamat po.'))).toBe(true);
    // The checks below would pass vacuously if nothing had been logged or stored.
    expect(output.some((line) => line.includes('ai provider refused'))).toBe(true);
    expect(responses.filter((text) => text.includes(SECRET))).toEqual([]);
    expect(output.filter((line) => line.includes(SECRET))).toEqual([]);
    const stored = await everyDocument();
    expect(stored.includes(me.user.id)).toBe(true);
    expect(stored.includes(SECRET)).toBe(false);
  });
});
