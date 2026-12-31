import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../../../app.js';
import type { PortCaller, RecordProvider } from '../../../core/module.js';
import type { ThreadItem } from '../../activities/index.js';
import { modules } from '../../index.js';
import { RELAXED_LIMITS, useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs } from '../../../test/session.js';
import { aiResolvers } from '../resolvers/index.js';
import { peekKey, setKey } from '../service/keyStore.js';
import { SecretKey } from '../service/secretKey.js';
import { canaryKey, okBody, stubFetch } from './helpers.js';

// draftReply / summarizeRecord / aiStatus over HTTP through the real guard. Records, threads and
// ticket messages come from fakes (other writers' modules); the provider is a stubbed fetch.
const TICKET = '64d0000000000000000000a1';
const DEAL = '64d0000000000000000000d1';
const HIDDEN = '64d0000000000000000000ff';
const readable = new Set([TICKET, DEAL]);
const provider = (title: string): RecordProvider => ({
  canRead: async (_ctx, id) => readable.has(id),
  describe: async (_ctx, ids) => ids.filter((id) => readable.has(id)).map((id) => ({ id, title })),
});
const at = new Date('2026-12-28T01:30:00.000Z');
let thread: ThreadItem[] = [];
const threadCalls: Array<{ caller: PortCaller; limit: number }> = [];
const resolvers = aiResolvers({
  activities: {
    threadFor: async (caller, _ref, limit) => {
      threadCalls.push({ caller, limit });
      return thread;
    },
  },
  tickets: {
    messagesFor: async () => [
      {
        id: 'm1',
        at,
        author: { id: 'c', name: 'Jose Reyes' },
        body: 'Hindi ako maka-login.',
        public: true,
      },
      {
        id: 'm2',
        at,
        author: { id: 'a', name: 'Agent' },
        body: 'VIP account, escalate.',
        public: false,
      },
    ],
  },
});
type Audited = { action: string; outcome: string; reason?: string; meta?: Record<string, unknown> };
const audited: Audited[] = [];
const options = {
  modules: modules.map((mod) => (mod.name === 'ai' ? { ...mod, resolvers } : mod)),
  records: { TICKET: provider('TCK-26-0000001-4 Login problem'), DEAL: provider('Ayala renewal') },
  audit: { insert: async (record: Audited) => void audited.push(record) },
};
const { app } = useTestApp(options);
afterEach(() => vi.unstubAllGlobals());

const DRAFT = `mutation ($ref: RecordRefInput!, $instruction: String) {
  draftReply(ref: $ref, instruction: $instruction) { text } }`;
const SUMMARY = `mutation ($ref: RecordRefInput!) { summarizeRecord(ref: $ref) { text } }`;
const STATUS = '{ aiStatus { available provider model } }';

async function withKey(role: 'SUPPORT_AGENT' | 'SALES_REP' = 'SUPPORT_AGENT') {
  const me = await signedInAs(app(), role);
  setKey(me.sessionId, {
    provider: 'OPENAI',
    model: 'gpt-4o-mini',
    key: new SecretKey(canaryKey().key),
  });
  return me;
}

describe('aiStatus', () => {
  it('available false with no key; the provider and model once set; never the key', async () => {
    const me = await signedInAs(app(), 'MARKETING');
    expect((await gqlAs(me, STATUS)).data).toEqual({
      aiStatus: { available: false, provider: null, model: null },
    });
    setKey(me.sessionId, {
      provider: 'OPENROUTER',
      model: 'openai/gpt-4o-mini',
      key: new SecretKey('sk-or-v1-0000000000000000000000'),
    });
    expect((await gqlAs(me, STATUS)).data).toEqual({
      aiStatus: { available: true, provider: 'OPENROUTER', model: 'openai/gpt-4o-mini' },
    });
  });

  it('VIEWER holds no ai:use', async () => {
    expect((await gqlAs(await signedInAs(app(), 'VIEWER'), STATUS)).code).toBe('FORBIDDEN');
  });
});

describe('draftReply', () => {
  it('without a key: AI_UNAVAILABLE, and no provider call', async () => {
    const { fake } = stubFetch(() => ({ status: 200, body: okBody.OPENAI('x') }));
    const me = await signedInAs(app(), 'SUPPORT_AGENT');
    const res = await gqlAs(me, DRAFT, { ref: { type: 'TICKET', id: TICKET } });
    expect(res.code).toBe('AI_UNAVAILABLE');
    expect(fake).not.toHaveBeenCalled();
  });

  it('a ticket: the draft from public replies only, with the instruction', async () => {
    const { calls } = stubFetch(() => ({ status: 200, body: okBody.OPENAI('Magandang araw po!') }));
    const me = await withKey();
    const res = await gqlAs(me, DRAFT, {
      ref: { type: 'TICKET', id: TICKET },
      instruction: 'Send the reset link.',
    });
    expect(res.errors).toEqual([]);
    expect(res.data).toEqual({ draftReply: { text: 'Magandang araw po!' } });
    const prompt = JSON.parse(calls[0]!.body).messages[1].content as string;
    expect(prompt.includes('Record: TCK-26-0000001-4 Login problem')).toBe(true);
    expect(prompt.includes('Instruction from the user: Send the reset link.')).toBe(true);
    expect(prompt.includes('Hindi ako maka-login.')).toBe(true);
    expect(prompt.includes('VIP account')).toBe(false);
  });

  it('a deal: from the activity thread (20 newest) read as the caller', async () => {
    thread = [
      {
        id: 't1',
        kind: 'MEETING',
        subject: 'Kickoff',
        body: 'Agreed on scope.',
        occurredAt: at,
        direction: null,
      },
    ];
    threadCalls.length = 0;
    const { calls } = stubFetch(() => ({ status: 200, body: okBody.OPENAI('Hi Jose,') }));
    const me = await withKey('SALES_REP');
    const res = await gqlAs(me, DRAFT, { ref: { type: 'DEAL', id: DEAL } });
    expect(res.data).toEqual({ draftReply: { text: 'Hi Jose,' } });
    expect(threadCalls).toHaveLength(1);
    expect(threadCalls[0]?.limit).toBe(20);
    expect(threadCalls[0]?.caller.principal?.id).toBe(me.user.id);
    expect(calls[0]!.body.includes('Agreed on scope.')).toBe(true);
  });

  it('a record the caller cannot read: NOT_FOUND (audited DENIED SCOPE), no provider call', async () => {
    const { fake } = stubFetch(() => ({ status: 200, body: okBody.OPENAI('x') }));
    const me = await withKey();
    audited.length = 0;
    const res = await gqlAs(me, DRAFT, { ref: { type: 'TICKET', id: HIDDEN } });
    expect(res.code).toBe('NOT_FOUND');
    expect(audited.map((a) => [a.action, a.reason])).toEqual([['security.denied-scope', 'SCOPE']]);
    expect(fake).not.toHaveBeenCalled();
  });

  it.each([
    [{ ref: { type: 'ACTIVITY', id: TICKET } }, 'ref.type'],
    [{ ref: { type: 'TICKET', id: 'not-an-id' } }, 'ref.id'],
    [{ ref: { type: 'TICKET', id: TICKET }, instruction: 'x'.repeat(301) }, 'instruction'],
  ])('%j: VALIDATION_ERROR on %s', async (vars, path) => {
    const res = await gqlAs(await withKey(), DRAFT, vars);
    expect(res.code).toBe('VALIDATION_ERROR');
    const fields = res.errors[0]?.extensions.fields as Array<{ path: string }>;
    expect(fields.map((f) => f.path)).toContain(path);
  });

  it('a key the provider rejects: AI_KEY_REJECTED and the key is dropped', async () => {
    stubFetch(() => ({ status: 401, body: { error: { message: 'bad key' } } }));
    const me = await withKey();
    const res = await gqlAs(me, DRAFT, { ref: { type: 'TICKET', id: TICKET } });
    expect(res.code).toBe('AI_KEY_REJECTED');
    expect(res.errors[0]?.message).toBe('The AI provider did not accept the key.');
    expect(peekKey(me.sessionId)).toBeUndefined();
  });

  it('a provider outage: AI_PROVIDER_ERROR and the key is kept', async () => {
    stubFetch(() => ({ status: 503, body: 'upstream down' }));
    const me = await withKey();
    const res = await gqlAs(me, DRAFT, { ref: { type: 'TICKET', id: TICKET } });
    expect(res.code).toBe('AI_PROVIDER_ERROR');
    expect(peekKey(me.sessionId)).toBeDefined();
  });
});

describe('summarizeRecord', () => {
  it('a ticket summary reads internal notes too, marked', async () => {
    const { calls } = stubFetch(() => ({ status: 200, body: okBody.OPENAI('Login issue; VIP.') }));
    const res = await gqlAs(await withKey(), SUMMARY, { ref: { type: 'TICKET', id: TICKET } });
    expect(res.data).toEqual({ summarizeRecord: { text: 'Login issue; VIP.' } });
    expect(calls[0]!.body.includes('internal note by Agent')).toBe(true);
  });

  it('a record with no history: VALIDATION_ERROR on ref, no provider call', async () => {
    thread = [];
    const { fake } = stubFetch(() => ({ status: 200, body: okBody.OPENAI('x') }));
    const res = await gqlAs(await withKey('SALES_REP'), SUMMARY, {
      ref: { type: 'DEAL', id: DEAL },
    });
    expect(res.code).toBe('VALIDATION_ERROR');
    expect(
      (res.errors[0]?.extensions.fields as Array<{ path: string; rule: string }>)[0],
    ).toMatchObject({
      path: 'ref',
      rule: 'empty',
    });
    expect(fake).not.toHaveBeenCalled();
  });
});

describe('the AI rate limit', () => {
  it('@limit(bucket: AI) applies per session', async () => {
    stubFetch(() => ({ status: 200, body: okBody.OPENAI('ok') }));
    const limited = await createApp({
      ...options,
      limits: { ...RELAXED_LIMITS, aiPerSession: { points: 2, duration: 60 } },
      logError: () => {},
    });
    const me = await signedInAs(limited, 'SUPPORT_AGENT');
    setKey(me.sessionId, {
      provider: 'OPENAI',
      model: 'gpt-4o-mini',
      key: new SecretKey(canaryKey().key),
    });
    const codes = [];
    for (let i = 0; i < 3; i += 1) {
      codes.push((await gqlAs(me, SUMMARY, { ref: { type: 'TICKET', id: TICKET } })).code);
    }
    expect(codes).toEqual([null, null, 'RATE_LIMITED']);
  });
});
