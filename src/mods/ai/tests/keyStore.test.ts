import { inspect } from 'node:util';

import { describe, expect, it } from 'vitest';

import {
  forget,
  heldCount,
  IDLE_MS,
  MAX_AGE_MS,
  peekKey,
  setKey,
  sweep,
  useKey,
} from '../service/keyStore.js';
import { SecretKey } from '../service/secretKey.js';
import { aiPort } from '../index.js';

let n = 0;
const sid = () => `session-${(n += 1)}-${Math.random().toString(36).slice(2)}`;
const T0 = Date.UTC(2026, 11, 31, 1, 0, 0);
const entry = (key = 'sk-test-0000000000000000000000') => ({
  provider: 'OPENAI' as const,
  model: 'gpt-4o-mini',
  key: new SecretKey(key),
});

describe('SecretKey', () => {
  it('prints [redacted] through JSON, String, templates and util.inspect; reveal() gives it', () => {
    const key = new SecretKey('sk-very-secret-value-123456');
    expect(JSON.stringify({ key })).toBe('{"key":"[redacted]"}');
    expect(String(key)).toBe('[redacted]');
    expect(`${key}`).toBe('[redacted]');
    expect(inspect({ key }, { depth: 5 }).includes('very-secret')).toBe(false);
    expect(Object.keys(key)).toEqual([]);
    expect(key.reveal()).toBe('sk-very-secret-value-123456');
  });
});

describe('key store', () => {
  it('holds one entry per session; forget drops it; forget of an unknown id is a no-op', () => {
    const a = sid();
    const b = sid();
    setKey(a, entry(), T0);
    setKey(b, entry(), T0);
    expect(peekKey(a, T0)?.model).toBe('gpt-4o-mini');
    forget(a);
    expect(peekKey(a, T0)).toBeUndefined();
    expect(peekKey(b, T0)).toBeDefined();
    expect(() => forget('never-seen')).not.toThrow();
    forget(b);
  });

  it('a new key replaces the old one for the same session', () => {
    const a = sid();
    setKey(a, entry(), T0);
    setKey(a, { ...entry(), provider: 'GEMINI', model: 'gemini-2.5-flash' }, T0 + 1000);
    expect(peekKey(a, T0 + 1000)).toMatchObject({ provider: 'GEMINI', setAt: T0 + 1000 });
    forget(a);
  });

  it('expires IDLE_MS after the last use; use slides it, a status read does not', () => {
    const H = 60 * 60_000;
    const used = sid();
    setKey(used, entry(), T0);
    expect(useKey(used, T0 + 3 * H)).toBeDefined();
    expect(peekKey(used, T0 + 3 * H + IDLE_MS - 1)).toBeDefined();
    expect(peekKey(used, T0 + 3 * H + IDLE_MS)).toBeUndefined();
    const read = sid();
    setKey(read, entry(), T0);
    expect(peekKey(read, T0 + IDLE_MS - 1)).toBeDefined();
    expect(peekKey(read, T0 + IDLE_MS)).toBeUndefined();
  });

  it('expires MAX_AGE_MS after it was set, even when used all along', () => {
    const a = sid();
    setKey(a, entry(), T0);
    for (let t = T0; t < T0 + MAX_AGE_MS; t += 60 * 60_000) expect(useKey(a, t)).toBeDefined();
    expect(useKey(a, T0 + MAX_AGE_MS)).toBeUndefined();
  });

  it('sweep drops only the expired entries', () => {
    const old = sid();
    const fresh = sid();
    setKey(old, entry(), T0);
    setKey(fresh, entry(), T0 + IDLE_MS);
    const before = heldCount();
    expect(sweep(T0 + IDLE_MS + 1)).toBeGreaterThanOrEqual(1);
    expect(heldCount()).toBeLessThan(before);
    expect(peekKey(fresh, T0 + IDLE_MS + 1)).toBeDefined();
    forget(fresh);
  });

  it('aiPort.forget is the store forget (the session hook)', async () => {
    const a = sid();
    setKey(a, entry(), Date.now());
    await aiPort.forget(a);
    expect(peekKey(a)).toBeUndefined();
  });
});
