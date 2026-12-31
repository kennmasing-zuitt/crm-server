import { beforeAll, describe, expect, it } from 'vitest';

import { useTestApp } from '../../../test/harness.js';
import { gqlAs } from '../../../test/session.js';
import {
  ARCHIVE,
  COMPANIES,
  COMPANY,
  type CompanyOut,
  companyInput,
  companyOf,
  CREATE,
  makeSales,
  SEARCH,
  TIMELINE,
  UPDATE,
} from './docs.js';

const { app } = useTestApp();
let sales: Awaited<ReturnType<typeof makeSales>>;
const ids: Record<string, string> = {};
let n = 0;
const next = () => (n += 1);
type Page = { companies: { items: CompanyOut[]; total: number; nextCursor: string | null } };
type Timeline = { timeline: { items: { kind: string; meta: { key: string; value: string }[] }[] } };

beforeAll(async () => {
  sales = await makeSales(app());
  ids.rep = (await companyOf(sales.rep.user.id, { name: 'Alon Marine Supply' })).id;
  ids.rep2 = (await companyOf(sales.rep2.user.id, { name: 'Bangko Kabuhayan' })).id;
  ids.rep3 = (await companyOf(sales.rep3.user.id, { name: 'Bituin Software Labs' })).id;
});

const listed = async (who: Parameters<typeof gqlAs>[0], filter = {}) =>
  (await gqlAs<Page>(who, COMPANIES, { filter, first: 50 })).data!.companies.items.map((c) => c.id);

describe('companies scope', () => {
  it('own / team / all on the owner; out of scope by id is NOT_FOUND', async () => {
    expect(await listed(sales.rep)).toEqual([ids.rep]);
    expect((await listed(sales.manager)).sort()).toEqual([ids.rep, ids.rep2].sort());
    for (const role of ['SUPPORT_ADMIN', 'MARKETING', 'SUPPORT_AGENT', 'VIEWER'] as const) {
      expect((await listed(await sales.as(role))).length, role).toBe(3);
    }
    expect((await gqlAs(sales.rep, COMPANY, { id: ids.rep2 })).code).toBe('NOT_FOUND');
    expect((await gqlAs(sales.manager, COMPANY, { id: ids.rep3 })).code).toBe('NOT_FOUND');
    const update = await gqlAs(sales.manager, UPDATE, {
      id: ids.rep3,
      v: 1,
      input: companyInput(next()),
    });
    expect(update.code).toBe('NOT_FOUND');
    expect((await gqlAs(sales.rep, ARCHIVE, { id: ids.rep2, v: 1 })).code).toBe('NOT_FOUND');
  });

  it('only roles with companies:write may create', async () => {
    for (const role of ['SUPPORT_ADMIN', 'MARKETING', 'SUPPORT_AGENT', 'VIEWER'] as const) {
      const res = await gqlAs(await sales.as(role), CREATE, { input: companyInput(next()) });
      expect(res.code, role).toBe('FORBIDDEN');
    }
  });

  it('search finds name words and domain prefixes inside the scope only', async () => {
    type Hits = { search: { id: string; subtitle: string | null }[] };
    const viewer = await sales.as('VIEWER');
    const marine = await gqlAs<Hits>(viewer, SEARCH, { q: 'mari' });
    expect(marine.data!.search.map((h) => h.id)).toEqual([ids.rep]);
    expect((await gqlAs<Hits>(sales.rep2, SEARCH, { q: 'alon' })).data!.search).toEqual([]);
  });
});

describe('companies mutations', () => {
  it('create defaults the owner, stores the form and writes COMPANY_CREATED', async () => {
    const res = await gqlAs<{ createCompany: CompanyOut }>(sales.rep, CREATE, {
      input: companyInput(next(), { domain: 'KuboHomes.COM.ph' }),
    });
    expect(res.errors).toEqual([]);
    const company = res.data!.createCompany;
    expect(company).toMatchObject({
      owner: { id: sales.rep.user.id },
      domain: 'kubohomes.com.ph',
      version: 1,
    });
    const timeline = await gqlAs<Timeline>(sales.rep, TIMELINE, { id: company.id });
    expect(timeline.data!.timeline.items.map((i) => i.kind)).toEqual(['COMPANY_CREATED']);
  });

  it('validates the SDL limits and names the field', async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ name: 'x'.repeat(121) }, 'input.name'],
      [{ name: '   ' }, 'input.name'],
      [{ domain: 'https://kubo.ph/about' }, 'input.domain'],
      [{ phone: '0447910000' }, 'input.phone'],
      [{ city: 'x'.repeat(61) }, 'input.city'],
    ];
    for (const [extra, path] of cases) {
      const res = await gqlAs(sales.rep, CREATE, { input: companyInput(next(), extra) });
      expect(res.code, path).toBe('VALIDATION_ERROR');
      expect((res.errors[0]!.extensions.fields as { path: string }[]).map((f) => f.path)).toContain(
        path,
      );
    }
  });

  it('a name equal after normalising is COMPANY_NAME_TAKEN, archived holders named', async () => {
    const dup = await gqlAs(sales.rep2, CREATE, {
      input: companyInput(next(), { name: 'alon marine, supply' }),
    });
    expect(dup.code).toBe('COMPANY_NAME_TAKEN');
    expect(dup.errors[0]!.extensions.fields).toEqual([
      { path: 'input.name', rule: 'taken', message: 'Another company already has this name.' },
    ]);
    await companyOf(sales.rep.user.id, { name: 'Pugad Hospitality', archived: true });
    const again = await gqlAs(sales.rep, CREATE, {
      input: companyInput(next(), { name: 'PUGAD hospitality.' }),
    });
    expect(again.errors[0]!.message).toBe('An archived company already has this name.');
  });

  it('update replaces the form with a version check; rename collisions and stale versions refused', async () => {
    const id = (await companyOf(sales.rep.user.id, { name: 'Sinag Solar', domain: 'sinag.ph' })).id;
    const input = { name: 'Sinag Solar Systems', industry: 'TECHNOLOGY' };
    const res = await gqlAs<{ updateCompany: CompanyOut }>(sales.rep, UPDATE, { id, v: 1, input });
    expect(res.errors).toEqual([]);
    expect(res.data!.updateCompany).toMatchObject({
      version: 2,
      domain: null,
      city: null,
      phone: null,
    });
    const timeline = await gqlAs<Timeline>(sales.rep, TIMELINE, { id });
    const fields = timeline.data!.timeline.items[0]!.meta.find((m) => m.key === 'fields')!.value;
    expect(fields.split(',').sort()).toEqual([
      'city',
      'domain',
      'industry',
      'name',
      'province',
      'size',
    ]);
    const stale = await gqlAs(sales.rep, UPDATE, { id, v: 1, input });
    expect(stale.code).toBe('VERSION_CONFLICT');
    expect(stale.errors[0]!.extensions.currentVersion).toBe(2);
    const clash = await gqlAs(sales.rep, UPDATE, {
      id,
      v: 2,
      input: { name: 'ALON marine supply' },
    });
    expect(clash.code).toBe('COMPANY_NAME_TAKEN');
  });

  it('reassigning needs an eligible owner inside the caller scope', async () => {
    const id = (await companyOf(sales.manager.user.id)).id;
    const agent = await sales.as('SUPPORT_AGENT');
    for (const ownerId of [sales.rep3.user.id, agent.user.id]) {
      const res = await gqlAs(sales.manager, UPDATE, {
        id,
        v: 1,
        input: companyInput(next(), { ownerId }),
      });
      expect(res.code).toBe('OWNER_NOT_ELIGIBLE');
    }
    const ok = await gqlAs<{ updateCompany: CompanyOut }>(sales.manager, UPDATE, {
      id,
      v: 1,
      input: companyInput(next(), { ownerId: sales.rep2.user.id }),
    });
    expect(ok.data!.updateCompany.owner.id).toBe(sales.rep2.user.id);
  });

  it('archive removes the company from lists and search, refuses edits, and is idempotent', async () => {
    const id = (await companyOf(sales.rep.user.id, { name: 'Mayumi Wellness Spa' })).id;
    const res = await gqlAs<{ archiveCompany: CompanyOut }>(sales.rep, ARCHIVE, { id, v: 1 });
    expect(res.data!.archiveCompany).toMatchObject({ archived: true, version: 2 });
    expect(await listed(sales.rep)).not.toContain(id);
    expect(await listed(sales.rep, { archived: true })).toContain(id);
    type Hits = { search: { id: string }[] };
    expect((await gqlAs<Hits>(sales.rep, SEARCH, { q: 'mayumi' })).data!.search).toEqual([]);
    expect((await gqlAs(sales.rep, UPDATE, { id, v: 2, input: companyInput(next()) })).code).toBe(
      'CONFLICT',
    );
    const twice = await gqlAs<{ archiveCompany: CompanyOut }>(sales.rep, ARCHIVE, { id, v: 2 });
    expect(twice.data!.archiveCompany.version).toBe(2);
    const timeline = await gqlAs<Timeline>(sales.rep, TIMELINE, { id });
    expect(timeline.data!.timeline.items.map((i) => i.kind)).toEqual(['COMPANY_ARCHIVED']);
  });

  it('pages by name with a cursor', async () => {
    const admin = await sales.as('SUPER_ADMIN');
    const first = await gqlAs<Page>(admin, COMPANIES, { first: 2 });
    const second = await gqlAs<Page>(admin, COMPANIES, {
      first: 50,
      cursor: first.data!.companies.nextCursor,
    });
    const names = [...first.data!.companies.items, ...second.data!.companies.items].map(
      (c) => c.name,
    );
    expect(names.length).toBe(first.data!.companies.total);
    expect(names).toEqual(
      [...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })),
    );
  });
});
