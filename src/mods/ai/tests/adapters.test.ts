import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AiProvider } from '../../../generated/graphql.js';
import { ADAPTERS } from '../adapters/index.js';
import { postJson } from '../adapters/http.js';
import { SecretKey } from '../service/secretKey.js';
import { canaryKey, okBody, stubFetch } from './helpers.js';

// Every adapter against an injected fetch: no network, never a real key. The key must travel in
// a header only, the call must refuse redirects, and a provider's error body never comes back.
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const REQUEST = { system: 'Be brief.', prompt: 'Record: Ayala Land renewal', maxTokens: 300 };

const EXPECTED: Record<AiProvider, { url: string; header: string; value: (k: string) => string }> =
  {
    ANTHROPIC: {
      url: 'https://api.anthropic.com/v1/messages',
      header: 'x-api-key',
      value: (k) => k,
    },
    OPENAI: {
      url: 'https://api.openai.com/v1/chat/completions',
      header: 'authorization',
      value: (k) => `Bearer ${k}`,
    },
    OPENROUTER: {
      url: 'https://openrouter.ai/api/v1/chat/completions',
      header: 'authorization',
      value: (k) => `Bearer ${k}`,
    },
    GEMINI: {
      url: 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent',
      header: 'x-goog-api-key',
      value: (k) => k,
    },
  };
const MODEL: Record<AiProvider, string> = {
  ANTHROPIC: 'claude-haiku-5-5',
  OPENAI: 'gpt-6-luna',
  OPENROUTER: 'openai/gpt-6-luna',
  GEMINI: 'gemini-3.8-flash',
};
const PROVIDERS = Object.keys(EXPECTED) as AiProvider[];

describe.each(PROVIDERS)('%s adapter', (provider) => {
  it('posts to its fixed host with the key in a header only, redirects refused', async () => {
    const { key, secret } = canaryKey();
    const { calls } = stubFetch(() => ({ status: 200, body: okBody[provider]('  Salamat po.  ') }));
    const text = await ADAPTERS[provider](new SecretKey(key), MODEL[provider], REQUEST);
    expect(text).toBe('Salamat po.');
    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.url).toBe(EXPECTED[provider].url);
    expect(call.init.method).toBe('POST');
    expect(call.init.redirect).toBe('error');
    expect(call.init.signal).toBeInstanceOf(AbortSignal);
    expect(call.headers[EXPECTED[provider].header]).toBe(EXPECTED[provider].value(key));
    expect(call.url.includes(secret)).toBe(false);
    expect(call.body.includes(secret)).toBe(false);
    // The prompt and system text are in the body; the model is the allow-listed one.
    expect(call.body.includes('Ayala Land renewal')).toBe(true);
    expect(call.body.includes('Be brief.')).toBe(true);
    if (provider !== 'GEMINI') expect(JSON.parse(call.body).model).toBe(MODEL[provider]);
    // OpenAI's GPT-6 models reason by default; drafts ask for none so the budget is the answer.
    const body = JSON.parse(call.body) as Record<string, unknown>;
    expect(body.reasoning_effort).toBe(provider === 'OPENAI' ? 'none' : undefined);
  });

  it.each([
    [401, 'AI_KEY_REJECTED'],
    [403, 'AI_KEY_REJECTED'],
    [402, 'AI_PROVIDER_ERROR'],
    [404, 'AI_PROVIDER_ERROR'],
    [429, 'AI_PROVIDER_ERROR'],
    [500, 'AI_PROVIDER_ERROR'],
    [503, 'AI_PROVIDER_ERROR'],
  ])(
    'status %i -> %s, the provider body (echoing the key) is not forwarded',
    async (status, code) => {
      const { key, secret } = canaryKey();
      stubFetch(() => ({
        status,
        body: { error: { message: `Incorrect API key provided: ${key}`, code: 'invalid_api_key' } },
      }));
      const error = await ADAPTERS[provider](new SecretKey(key), MODEL[provider], REQUEST).catch(
        (e: unknown) => e,
      );
      expect(error).toMatchObject({ code });
      const err = error as Error & { extra?: unknown; cause?: unknown };
      expect(err.message.includes(secret)).toBe(false);
      expect(err.message.includes('Incorrect API key')).toBe(false);
      expect(err.cause).toBeUndefined();
      expect(JSON.stringify(err.extra).includes(secret)).toBe(false);
    },
  );

  it('a network failure (a refused redirect, a timeout) is AI_PROVIDER_ERROR', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed: redirect mode is set to error');
      }),
    );
    await expect(
      ADAPTERS[provider](new SecretKey(canaryKey().key), MODEL[provider], REQUEST),
    ).rejects.toMatchObject({ code: 'AI_PROVIDER_ERROR' });
  });

  it('an answer without text, or not JSON, is AI_PROVIDER_ERROR', async () => {
    stubFetch(() => ({ status: 200, body: { unexpected: true } }));
    await expect(
      ADAPTERS[provider](new SecretKey(canaryKey().key), MODEL[provider], REQUEST),
    ).rejects.toMatchObject({ code: 'AI_PROVIDER_ERROR' });
    stubFetch(() => ({ status: 200, body: '<html>gateway</html>' }));
    await expect(
      ADAPTERS[provider](new SecretKey(canaryKey().key), MODEL[provider], REQUEST),
    ).rejects.toMatchObject({ code: 'AI_PROVIDER_ERROR' });
  });
});

describe('Gemini key errors', () => {
  it('400 with reason API_KEY_INVALID is AI_KEY_REJECTED; another 400 is AI_PROVIDER_ERROR', async () => {
    const { key } = canaryKey('AIza');
    stubFetch(() => ({
      status: 400,
      body: { error: { status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } },
    }));
    await expect(ADAPTERS.GEMINI(new SecretKey(key), MODEL.GEMINI, REQUEST)).rejects.toMatchObject({
      code: 'AI_KEY_REJECTED',
    });
    stubFetch(() => ({ status: 400, body: { error: { status: 'INVALID_ARGUMENT' } } }));
    await expect(ADAPTERS.GEMINI(new SecretKey(key), MODEL.GEMINI, REQUEST)).rejects.toMatchObject({
      code: 'AI_PROVIDER_ERROR',
    });
  });
});

describe('postJson: only the four fixed hosts', () => {
  it.each([
    'https://evil.example/v1/chat/completions',
    'http://api.openai.com/v1/chat/completions',
    'https://api.openai.com:8443/v1/chat/completions',
    'https://user:pass@api.openai.com/v1/chat/completions',
    'https://api.openai.com.evil.example/v1/chat/completions',
    'https://openrouter.ai.evil.example/api',
    'https://127.0.0.1/v1/messages',
  ])('refuses %s before any fetch', async (url) => {
    const { fake } = stubFetch(() => ({ status: 200, body: {} }));
    await expect(postJson('OPENAI', url, {}, {})).rejects.toMatchObject({
      code: 'AI_PROVIDER_ERROR',
      message: 'The AI provider is not allowed.',
    });
    expect(fake).not.toHaveBeenCalled();
  });
});
