import { Types } from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';

import { makeContact } from '../../../test/factories/people.js';
import { useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs, type SignedIn } from '../../../test/session.js';
import { contactTokens } from '../service/tokens.js';
import { CONTACTS, type ContactOut } from './docs.js';

const { app } = useTestApp();
let admin: SignedIn;
const companyId = new Types.ObjectId();
const ownerId = new Types.ObjectId();
type Page = { contacts: { items: ContactOut[]; total: number; nextCursor: string | null } };

const FAMILIES = ['Peña', 'peña', 'Abad', 'Zamora', 'dela Cruz', 'Ocampo', 'Ocampo'];

beforeAll(async () => {
  admin = await signedInAs(app(), 'REGULAR_ADMIN');
  for (let i = 0; i < 25; i += 1) {
    const name = {
      given: `Ana ${String.fromCharCode(65 + (i % 26))}`,
      family: FAMILIES[i % FAMILIES.length]!,
    };
    const phone = `+6392200000${String(i).padStart(2, '0')}`;
    await makeContact({
      name,
      email: `ana${i}@diwa.edu.ph`,
      phone,
      ownerId: i < 5 ? ownerId : new Types.ObjectId(),
      lifecycle: i % 2 ? 'CUSTOMER' : 'LEAD',
      tags: i % 3 ? [] : ['vip'],
      ...(i < 4 ? { companyId } : {}),
      searchTokens: contactTokens({ name, email: `ana${i}@diwa.edu.ph`, phone }),
    });
  }
});

describe('contacts list', () => {
  it('pages by family then given name with a keyset cursor, every row once', async () => {
    const seen: ContactOut[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res: Awaited<ReturnType<typeof gqlAs<Page>>> = await gqlAs<Page>(admin, CONTACTS, {
        first: 10,
        cursor,
      });
      expect(res.errors).toEqual([]);
      expect(res.data!.contacts.total).toBe(25);
      seen.push(...res.data!.contacts.items);
      cursor = res.data!.contacts.nextCursor;
      pages += 1;
    } while (cursor);
    expect(pages).toBe(3);
    expect(new Set(seen.map((c) => c.id)).size).toBe(25);
    const keys = seen.map((c) =>
      `${c.name.family}|${c.name.given}`.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase(),
    );
    expect(keys).toEqual(
      [...keys].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })),
    );
  });

  it('filters by owner, lifecycle, company, tag and q (name, email and phone prefixes)', async () => {
    const total = async (filter: Record<string, unknown>) =>
      (await gqlAs<Page>(admin, CONTACTS, { filter })).data!.contacts.total;
    expect(await total({ ownerId: String(ownerId) })).toBe(5);
    expect(await total({ lifecycle: 'CUSTOMER' })).toBe(12);
    expect(await total({ companyId: String(companyId) })).toBe(4);
    expect(await total({ tag: 'vip' })).toBe(9);
    expect(await total({ q: 'pena' })).toBe(8);
    expect(await total({ q: 'ana zam' })).toBe(4);
    expect(await total({ q: 'ana1@' })).toBe(1);
    expect(await total({ q: '0922 000 0012' })).toBe(1);
    expect(await total({ q: '+63922' })).toBe(25);
  });

  it('refuses a forged cursor, a one-letter q and a page over 50', async () => {
    const forged = await gqlAs(admin, CONTACTS, { cursor: 'not-a-cursor' });
    expect(forged.code).toBe('VALIDATION_ERROR');
    const short = await gqlAs(admin, CONTACTS, { filter: { q: 'a' } });
    expect(short.code).toBe('VALIDATION_ERROR');
    const big = await gqlAs(admin, CONTACTS, { first: 51 });
    expect(big.code).toBe('VALIDATION_ERROR');
  });
});
