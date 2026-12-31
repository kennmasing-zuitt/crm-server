import { describe, expect, it } from 'vitest';

import { RECORD_TYPES, type SearchHit } from '../../../core/ports.js';
import type { SearchProvider } from '../../../core/providers.js';
import { fakeContext } from '../../../test/contexts.js';
import { SearchArgs } from '../dto/search.zod.js';
import { fanOut } from '../service/fanOut.js';

const hit = (type: SearchHit['type'], n: number): SearchHit => ({
  type,
  id: `${type.toLowerCase()}-${n}`,
  title: `${type} ${n}`,
  subtitle: null,
});
const many =
  (type: SearchHit['type'], count: number): SearchProvider =>
  async () =>
    Array.from({ length: count }, (_, i) => hit(type, i));

describe('search(q) fan-out', () => {
  it('groups hits in RecordType order, at most `first` per type', async () => {
    const { ctx } = fakeContext();
    const hits = await fanOut(
      ctx,
      { TICKET: many('TICKET', 2), CONTACT: many('CONTACT', 12), DEAL: many('DEAL', 1) },
      'santos',
      null,
      8,
    );
    expect(hits.map((h) => h.type)).toEqual([
      ...Array(8).fill('CONTACT'),
      'DEAL',
      'TICKET',
      'TICKET',
    ]);
  });

  it('asks only the requested types, and drops hits of another type than the provider', async () => {
    const asked: string[] = [];
    const { ctx } = fakeContext();
    const spy =
      (type: SearchHit['type']): SearchProvider =>
      async () => {
        asked.push(type);
        return [hit(type, 1), hit('DEAL', 99)];
      };
    const hits = await fanOut(
      ctx,
      { CONTACT: spy('CONTACT'), COMPANY: spy('COMPANY') },
      'cruz',
      ['COMPANY'],
      8,
    );
    expect(asked).toEqual(['COMPANY']);
    expect(hits).toEqual([hit('COMPANY', 1)]);
  });

  it('passes the caller to every provider (each applies its own key and scope)', async () => {
    const { ctx } = fakeContext({ permissions: new Set(['contacts:read']) });
    const gated: SearchProvider = async (caller, q) =>
      caller.permissions.has('contacts:read') ? [hit('CONTACT', q.length)] : [];
    const denied: SearchProvider = async (caller) =>
      caller.permissions.has('deals:read') ? [hit('DEAL', 1)] : [];
    const hits = await fanOut(ctx, { CONTACT: gated, DEAL: denied }, 'reyes', null, 8);
    expect(hits).toEqual([hit('CONTACT', 5)]);
  });

  it('arguments: q 2-60 characters (trimmed), first 1-8, types optional', () => {
    expect(SearchArgs.parse({ q: '  ab ' })).toEqual({ q: 'ab', types: null, first: 8 });
    expect(SearchArgs.safeParse({ q: 'a' }).success).toBe(false);
    expect(SearchArgs.safeParse({ q: 'x'.repeat(61) }).success).toBe(false);
    expect(SearchArgs.safeParse({ q: 'ana', first: 9 }).success).toBe(false);
    expect(SearchArgs.safeParse({ q: 'ana', first: 0 }).success).toBe(false);
    expect(SearchArgs.safeParse({ q: 'ana', types: ['SPACESHIP'] }).success).toBe(false);
    expect(SearchArgs.parse({ q: 'ana', types: [...RECORD_TYPES] }).types).toEqual(RECORD_TYPES);
  });
});
