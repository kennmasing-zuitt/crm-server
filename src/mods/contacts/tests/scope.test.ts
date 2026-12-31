import { beforeAll, describe, expect, it } from 'vitest';

import { useTestApp } from '../../../test/harness.js';
import { gqlAs } from '../../../test/session.js';
import {
  ARCHIVE,
  CONTACT,
  CONTACTS,
  type ContactOut,
  contactInput,
  CREATE,
  SEARCH,
  UPDATE,
} from './docs.js';
import { type Cast, companyOf, contactOf, makeCast } from './people.js';

// Scope own/team/all (plan C section 4) lives in the repository query; an id outside the scope
// is NOT_FOUND, never FORBIDDEN (graft 8). Masking (DECISIONS 13) is merged last on every read.
const { app } = useTestApp();
let cast: Cast;
const ids: Record<string, string> = {};
type Page = { contacts: { items: ContactOut[]; total: number } };

beforeAll(async () => {
  cast = await makeCast(app());
  const company = await companyOf(cast.rep.user.id, { name: 'Habi Textiles' });
  ids.company = company.id;
  ids.rep = (await contactOf(cast.rep.user.id, { companyId: company.doc._id })).id;
  ids.rep2 = (await contactOf(cast.rep2.user.id, { companyId: company.doc._id })).id;
  ids.manager = (await contactOf(cast.manager.user.id)).id;
  ids.rep3 = (await contactOf(cast.rep3.user.id)).id;
});

const listed = async (who: Parameters<typeof gqlAs>[0]) => {
  const res = await gqlAs<Page>(who, CONTACTS, { first: 50 });
  expect(res.errors).toEqual([]);
  return res.data!.contacts.items.map((c) => c.id).sort();
};

describe('contacts scope', () => {
  it('a Sales Rep lists only their own contacts; a Sales Manager their team; admins all', async () => {
    expect(await listed(cast.rep)).toEqual([ids.rep]);
    expect(await listed(cast.rep3)).toEqual([ids.rep3]);
    expect(await listed(cast.manager)).toEqual([ids.rep, ids.rep2, ids.manager].sort());
    const all = Object.entries(ids)
      .filter(([k]) => k !== 'company')
      .map(([, v]) => v)
      .sort();
    for (const role of [
      'SUPER_ADMIN',
      'REGULAR_ADMIN',
      'MARKETING',
      'SUPPORT_AGENT',
      'VIEWER',
    ] as const) {
      expect(await listed(await cast.as(role)), role).toEqual(all);
    }
  });

  it('a contact outside the scope is NOT_FOUND by id, for reads and every write', async () => {
    const read = await gqlAs(cast.rep, CONTACT, { id: ids.rep2 });
    expect(read.code).toBe('NOT_FOUND');
    const cebu = await gqlAs(cast.manager, CONTACT, { id: ids.rep3 });
    expect(cebu.code).toBe('NOT_FOUND');
    const update = await gqlAs(cast.rep, UPDATE, { id: ids.rep2, v: 1, input: contactInput(1) });
    expect(update.code).toBe('NOT_FOUND');
    const archive = await gqlAs(cast.manager, ARCHIVE, { id: ids.rep3, v: 1 });
    expect(archive.code).toBe('NOT_FOUND');
  });

  it('roles without contacts:write are refused before any lookup', async () => {
    for (const role of ['MARKETING', 'VIEWER', 'SUPPORT_ADMIN'] as const) {
      const res = await gqlAs(await cast.as(role), CREATE, { input: contactInput(2) });
      expect(res.code, role).toBe('FORBIDDEN');
    }
  });

  it('a Sales Rep sees the company of their contact; a company out of scope reads as null', async () => {
    const mine = await gqlAs<{ contact: ContactOut }>(cast.rep, CONTACT, { id: ids.rep });
    expect(mine.data!.contact.company).toEqual({
      type: 'COMPANY',
      id: ids.company,
      title: 'Habi Textiles',
    });
    const theirs = await gqlAs<{ contact: ContactOut }>(cast.rep2, CONTACT, { id: ids.rep2 });
    expect(theirs.data!.contact.companyId).toBe(ids.company);
    expect(theirs.data!.contact.company).toBeNull();
  });
});

describe('contacts masking (DECISIONS 13)', () => {
  it('Support Admin and Viewer get masked email and phone and no birth date', async () => {
    for (const role of ['SUPPORT_ADMIN', 'VIEWER'] as const) {
      const res = await gqlAs<{ contact: ContactOut }>(await cast.as(role), CONTACT, {
        id: ids.rep,
      });
      const contact = res.data!.contact;
      expect(contact.masked, role).toBe(true);
      expect(contact.email, role).toMatch(/^l•••@habi\.com\.ph$/);
      expect(contact.phone, role).toMatch(/^\+63•••••\d{4}$/);
      expect(contact.birthDate, role).toBeNull();
      const list = await gqlAs<Page>(await cast.as(role), CONTACTS, { first: 50 });
      expect(
        list.data!.contacts.items.every((c) => c.masked && c.birthDate === null),
        role,
      ).toBe(true);
    }
  });

  it('Marketing, agents and owners read the real values', async () => {
    for (const who of [await cast.as('MARKETING'), await cast.as('SUPPORT_AGENT'), cast.rep]) {
      const res = await gqlAs<{ contact: ContactOut }>(who, CONTACT, { id: ids.rep });
      expect(res.data!.contact.masked).toBe(false);
      expect(res.data!.contact.email).toMatch(/^liza\.soriano\d+@habi\.com\.ph$/);
      expect(res.data!.contact.birthDate).toBe('1990-07-21');
    }
  });

  it('search hits are scope-filtered and their email subtitle is masked for masked roles', async () => {
    type Hits = { search: { id: string; subtitle: string | null }[] };
    const repHits = await gqlAs<Hits>(cast.rep, SEARCH, { q: 'liza', types: ['CONTACT'] });
    expect(repHits.data!.search.map((h) => h.id)).toEqual([ids.rep]);
    expect(repHits.data!.search[0]!.subtitle).toBe('Habi Textiles');
    const viewer = await cast.as('VIEWER');
    const hits = await gqlAs<Hits>(viewer, SEARCH, { q: 'liza', types: ['CONTACT'] });
    const noCompany = hits.data!.search.find((h) => h.id === ids.manager)!;
    expect(noCompany.subtitle).toMatch(/^l•••@habi\.com\.ph$/);
  });
});
