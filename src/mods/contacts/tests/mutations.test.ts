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
  SET_COMPANY,
  TIMELINE,
  type TimelineOut,
  UPDATE,
} from './docs.js';
import { type Cast, companyOf, makeCast } from './people.js';

const { app } = useTestApp();
let cast: Cast;
let n = 0;
const next = () => (n += 1);
type Created = { createContact: ContactOut };

beforeAll(async () => {
  cast = await makeCast(app());
});

const create = async (who = cast.rep, extra: Record<string, unknown> = {}) => {
  const res = await gqlAs<Created>(who, CREATE, { input: contactInput(next(), extra) });
  expect(res.errors).toEqual([]);
  return res.data!.createContact;
};
const timelineOf = async (id: string, who = cast.rep) =>
  (await gqlAs<TimelineOut>(who, TIMELINE, { ref: { type: 'CONTACT', id } })).data!.timeline.items;

describe('createContact', () => {
  it('stores the form, defaults the owner to the caller and writes CONTACT_CREATED with the company', async () => {
    const company = await companyOf(cast.rep.user.id, { name: 'Tanglaw Learning Center' });
    const contact = await create(cast.rep, {
      companyId: company.id,
      country: 'ph',
      tags: ['vip', 'vip'],
    });
    expect(contact).toMatchObject({
      owner: { id: cast.rep.user.id },
      lifecycle: 'PROSPECT',
      country: 'PH',
      tags: ['vip'],
      version: 1,
      archived: false,
      masked: false,
      company: { type: 'COMPANY', id: company.id, title: 'Tanglaw Learning Center' },
    });
    const [entry] = await timelineOf(contact.id);
    expect(entry).toMatchObject({ kind: 'CONTACT_CREATED', summary: 'Contact created' });
    expect(entry!.refs.map((r) => r.type).sort()).toEqual(['COMPANY', 'CONTACT']);
    const companyTimeline = await gqlAs<TimelineOut>(cast.rep, TIMELINE, {
      ref: { type: 'COMPANY', id: company.id },
    });
    expect(companyTimeline.data!.timeline.items.map((i) => i.kind)).toContain('CONTACT_CREATED');
  });

  it('refuses each field over its SDL limit, naming the field', async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ name: { given: 'x'.repeat(61), family: 'Cruz' } }, 'input.name.given'],
      [{ email: 'not-an-email' }, 'input.email'],
      [{ phone: '09171234567' }, 'input.phone'],
      [{ jobTitle: 'x'.repeat(81) }, 'input.jobTitle'],
      [{ city: 'x'.repeat(61) }, 'input.city'],
      [{ country: 'PHL' }, 'input.country'],
      [{ birthDate: '1899-12-31' }, 'input.birthDate'],
      [{ birthDate: '2999-01-01' }, 'input.birthDate'],
      [{ tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }, 'input.tags'],
      [{ tags: ['x'.repeat(31)] }, 'input.tags.0'],
    ];
    for (const [extra, path] of cases) {
      const res = await gqlAs(cast.rep, CREATE, { input: contactInput(next(), extra) });
      expect(res.code, path).toBe('VALIDATION_ERROR');
      const fields = res.errors[0]!.extensions.fields as { path: string }[];
      expect(
        fields.map((f) => f.path),
        path,
      ).toContain(path);
    }
  });

  it('a duplicate email (any case) is CONTACT_EMAIL_TAKEN on input.email, archived holders named', async () => {
    const first = await create();
    const dup = await gqlAs(cast.rep2, CREATE, {
      input: contactInput(next(), { email: first.email!.toUpperCase() }),
    });
    expect(dup.code).toBe('CONTACT_EMAIL_TAKEN');
    expect(dup.errors[0]!.message).toBe('Another contact already uses this email.');
    expect(dup.errors[0]!.extensions.fields).toEqual([
      { path: 'input.email', rule: 'taken', message: 'Another contact already uses this email.' },
    ]);
    await gqlAs(cast.rep, ARCHIVE, { id: first.id, v: 1 });
    const again = await gqlAs(cast.rep, CREATE, {
      input: contactInput(next(), { email: first.email }),
    });
    expect(again.errors[0]!.message).toBe('An archived contact already uses this email.');
  });

  it('the owner must be active, hold contacts:write and be inside the caller scope', async () => {
    const viewer = await cast.as('VIEWER');
    const cases: [typeof cast.rep, string][] = [
      [cast.rep, cast.rep2.user.id],
      [cast.manager, cast.rep3.user.id],
      [cast.manager, viewer.user.id],
    ];
    for (const [who, ownerId] of cases) {
      const res = await gqlAs(who, CREATE, { input: contactInput(next(), { ownerId }) });
      expect(res.code).toBe('OWNER_NOT_ELIGIBLE');
    }
    const ok = await create(cast.manager, { ownerId: cast.rep2.user.id });
    expect(ok.owner.id).toBe(cast.rep2.user.id);
    const agent = await create(await cast.as('SUPPORT_AGENT'));
    expect(agent.version).toBe(1);
  });

  it('a company the caller cannot read is refused on input.companyId', async () => {
    const other = await companyOf(cast.rep2.user.id);
    const res = await gqlAs(cast.rep, CREATE, {
      input: contactInput(next(), { companyId: other.id }),
    });
    expect(res.code).toBe('VALIDATION_ERROR');
    expect(res.errors[0]!.extensions.fields).toEqual([
      { path: 'input.companyId', rule: 'not_found', message: 'Company not found.' },
    ]);
  });
});

describe('updateContact', () => {
  it('replaces the form, bumps the version and records the changed field names', async () => {
    const contact = await create();
    const input = contactInput(999, { jobTitle: undefined, lifecycle: 'CUSTOMER' });
    const res = await gqlAs<{ updateContact: ContactOut }>(cast.rep, UPDATE, {
      id: contact.id,
      v: 1,
      input,
    });
    expect(res.errors).toEqual([]);
    expect(res.data!.updateContact).toMatchObject({
      version: 2,
      jobTitle: null,
      lifecycle: 'CUSTOMER',
    });
    const [entry] = await timelineOf(contact.id);
    expect(entry!.kind).toBe('CONTACT_UPDATED');
    const fields = entry!.meta.find((m) => m.key === 'fields')!.value!.split(',');
    expect(fields.sort()).toEqual(['email', 'jobTitle', 'lifecycle', 'name', 'phone']);
  });

  it('an unchanged form keeps the version and writes no entry', async () => {
    const contact = await create();
    const input = contactInput(n);
    const res = await gqlAs<{ updateContact: ContactOut }>(cast.rep, UPDATE, {
      id: contact.id,
      v: 1,
      input,
    });
    expect(res.data!.updateContact.version).toBe(1);
    expect((await timelineOf(contact.id)).map((e) => e.kind)).toEqual(['CONTACT_CREATED']);
  });

  it('a stale expectedVersion is VERSION_CONFLICT with the current version', async () => {
    const contact = await create();
    await gqlAs(cast.rep, UPDATE, { id: contact.id, v: 1, input: contactInput(next()) });
    const stale = await gqlAs(cast.rep, UPDATE, {
      id: contact.id,
      v: 1,
      input: contactInput(next()),
    });
    expect(stale.code).toBe('VERSION_CONFLICT');
    expect(stale.errors[0]!.extensions.currentVersion).toBe(2);
  });
});

describe('archiveContact and setContactCompany', () => {
  it('archive hides the contact from lists and search, keeps it readable, and refuses edits', async () => {
    const contact = await create();
    const res = await gqlAs<{ archiveContact: ContactOut }>(cast.rep, ARCHIVE, {
      id: contact.id,
      v: 1,
    });
    expect(res.data!.archiveContact).toMatchObject({ archived: true, version: 2 });
    type Page = { contacts: { items: ContactOut[] } };
    const active = await gqlAs<Page>(cast.rep, CONTACTS, { first: 50 });
    expect(active.data!.contacts.items.map((c) => c.id)).not.toContain(contact.id);
    const archived = await gqlAs<Page>(cast.rep, CONTACTS, { filter: { archived: true } });
    expect(archived.data!.contacts.items.map((c) => c.id)).toContain(contact.id);
    const hits = await gqlAs<{ search: { id: string }[] }>(cast.rep, SEARCH, {
      q: contact.name.family,
    });
    expect(hits.data!.search.map((h) => h.id)).not.toContain(contact.id);
    expect((await gqlAs(cast.rep, CONTACT, { id: contact.id })).errors).toEqual([]);
    const edit = await gqlAs(cast.rep, UPDATE, {
      id: contact.id,
      v: 2,
      input: contactInput(next()),
    });
    expect(edit.code).toBe('CONFLICT');
    const twice = await gqlAs<{ archiveContact: ContactOut }>(cast.rep, ARCHIVE, {
      id: contact.id,
      v: 2,
    });
    expect(twice.data!.archiveContact.version).toBe(2);
    const kinds = (await timelineOf(contact.id)).map((e) => e.kind);
    expect(kinds).toEqual(['CONTACT_ARCHIVED', 'CONTACT_CREATED']);
  });

  it('setContactCompany links, moves and clears, with an entry on the contact and both companies', async () => {
    const a = await companyOf(cast.rep.user.id, { name: 'Sulong Trucking' });
    const b = await companyOf(cast.rep.user.id, { name: 'Habi Textiles' });
    const contact = await create();
    type Set = { setContactCompany: ContactOut };
    const linked = await gqlAs<Set>(cast.rep, SET_COMPANY, {
      id: contact.id,
      v: 1,
      companyId: a.id,
    });
    expect(linked.data!.setContactCompany.company?.title).toBe('Sulong Trucking');
    const moved = await gqlAs<Set>(cast.rep, SET_COMPANY, {
      id: contact.id,
      v: 2,
      companyId: b.id,
    });
    expect(moved.data!.setContactCompany).toMatchObject({ companyId: b.id, version: 3 });
    const [entry] = await timelineOf(contact.id);
    expect(entry).toMatchObject({
      kind: 'CONTACT_COMPANY_CHANGED',
      summary: 'Company set to Habi Textiles',
    });
    expect(
      entry!.refs
        .filter((r) => r.type === 'COMPANY')
        .map((r) => r.id)
        .sort(),
    ).toEqual([a.id, b.id].sort());
    const cleared = await gqlAs<Set>(cast.rep, SET_COMPANY, {
      id: contact.id,
      v: 3,
      companyId: null,
    });
    expect(cleared.data!.setContactCompany).toMatchObject({
      companyId: null,
      company: null,
      version: 4,
    });
    const hidden = await companyOf(cast.rep2.user.id);
    const refused = await gqlAs(cast.rep, SET_COMPANY, {
      id: contact.id,
      v: 4,
      companyId: hidden.id,
    });
    expect(refused.code).toBe('VALIDATION_ERROR');
  });
});
