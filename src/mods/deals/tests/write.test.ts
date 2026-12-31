import { beforeAll, describe, expect, it } from 'vitest';

import { useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs } from '../../../test/session.js';
import {
  appOptions,
  companies,
  contacts,
  CREATE,
  createAs,
  DEAL_FIELDS,
  type DealOut,
  salesPerson,
  TIMELINE,
} from './helpers.js';

const { app } = useTestApp(appOptions());

type People = Awaited<ReturnType<typeof salesPerson>>;
let rep: People, rep2: People, manager: People;

const UPDATE = `mutation ($id: ID!, $v: Int!, $input: UpdateDealInput!) {
  updateDeal(id: $id, expectedVersion: $v, input: $input) { ${DEAL_FIELDS} } }`;

type Timeline = {
  timeline: {
    items: Array<{
      kind: string;
      summary: string;
      refs: Array<{ type: string; id: string; title: string }>;
      meta: Array<{ key: string; value: string }>;
    }>;
  };
};

beforeAll(async () => {
  rep = await salesPerson(app(), 'SALES_REP');
  rep2 = await salesPerson(app(), 'SALES_REP');
  manager = await salesPerson(app(), 'SALES_MANAGER');
});

describe('createDeal', () => {
  it('creates an open deal owned by the caller, at the end of its column, with DEAL_CREATED on every link', async () => {
    const first = await createAs(rep, {
      contactIds: [rep.contactId],
      expectedCloseOn: '2027-02-15',
    });
    const second = await createAs(rep, { amount: 7_654_325 });
    expect(first).toMatchObject({
      stage: 'LEAD',
      probability: 10,
      weighted: 2_500_000,
      owner: { id: rep.user.id },
      company: { type: 'COMPANY', id: rep.companyId },
      contacts: [{ type: 'CONTACT', id: rep.contactId }],
      expectedCloseOn: '2027-02-15',
      stale: false,
      followUpDue: false,
      nextActivity: { state: 'NONE', at: null },
      version: 1,
    });
    expect(second.weighted).toBe(765_433); // 765,432.5 centavos rounds half away from zero
    expect(second.position).toBeGreaterThan(first.position);
    const tl = await gqlAs<Timeline>(rep, TIMELINE, { id: first.id });
    expect(tl.data!.timeline.items).toHaveLength(1);
    const [entry] = tl.data!.timeline.items;
    expect(entry!.kind).toBe('DEAL_CREATED');
    expect(entry!.summary).toBe('Created in Lead at ₱250,000.00');
    expect(entry!.meta).toEqual([{ key: 'stage', value: 'LEAD' }]);
    expect(entry!.refs.map((r) => `${r.type}:${r.id}`)).toEqual([
      `DEAL:${first.id}`,
      `COMPANY:${rep.companyId}`,
      `CONTACT:${rep.contactId}`,
    ]);
  });

  it('a company or contact the caller cannot read is VALIDATION_ERROR on that field', async () => {
    const res = await gqlAs(rep, CREATE, {
      input: {
        title: 'X',
        amount: 1,
        companyId: rep2.companyId,
        contactIds: [rep.contactId, rep2.contactId],
      },
    });
    expect(res.code).toBe('VALIDATION_ERROR');
    expect(res.errors[0]?.extensions.fields).toEqual([
      expect.objectContaining({ path: 'input.companyId', message: 'Company not found.' }),
    ]);
    const contact = await gqlAs(rep, CREATE, {
      input: {
        title: 'X',
        amount: 1,
        companyId: rep.companyId,
        contactIds: [rep.contactId, rep2.contactId],
      },
    });
    expect(contact.errors[0]?.extensions.fields).toEqual([
      expect.objectContaining({ path: 'input.contactIds.1', message: 'Contact not found.' }),
    ]);
  });

  it('refuses bad input with the SDL limits, naming each field', async () => {
    const res = await gqlAs(rep, CREATE, {
      input: {
        title: 'x'.repeat(121),
        amount: 100,
        stage: 'WON',
        companyId: rep.companyId,
        contactIds: Array.from({ length: 11 }, () => rep.contactId),
        expectedCloseOn: '1999-12-31',
      },
    });
    expect(res.code).toBe('VALIDATION_ERROR');
    const paths = (res.errors[0]?.extensions.fields as Array<{ path: string }>).map((f) => f.path);
    expect(paths.sort()).toEqual(
      ['input.contactIds', 'input.expectedCloseOn', 'input.stage', 'input.title'].sort(),
    );
    // Over 10^13 centavos and impossible dates never reach the service: the scalars refuse them.
    for (const bad of [
      { amount: 10_000_000_000_001 },
      { amount: 1.5 },
      { expectedCloseOn: '2027-02-30' },
    ]) {
      const scalar = await gqlAs(rep, CREATE, {
        input: { title: 'S', amount: 1, companyId: rep.companyId, ...bad },
      });
      expect(scalar.data, JSON.stringify(bad)).toBeNull();
      expect(scalar.code, JSON.stringify(bad)).toBe('BAD_USER_INPUT');
    }
  });

  it('owner rules: a rep owns only their deals; a manager may give one to a teammate; admins need a sales owner', async () => {
    const res = await gqlAs(rep, CREATE, {
      input: { title: 'Y', amount: 1, companyId: rep.companyId, ownerId: rep2.user.id },
    });
    expect(res.code).toBe('OWNER_NOT_ELIGIBLE');
    const forRep = await createAs(manager, { ownerId: rep.user.id });
    expect(forRep.owner.id).toBe(rep.user.id);
    const cebu = await salesPerson(app(), 'SALES_REP', 'Cebu');
    expect(
      (
        await gqlAs(manager, CREATE, {
          input: { title: 'Z', amount: 1, companyId: manager.companyId, ownerId: cebu.user.id },
        })
      ).code,
    ).toBe('OWNER_NOT_ELIGIBLE');
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    const adminCompany = companies.add('Admin Corp', admin.user.id);
    const own = await gqlAs(admin, CREATE, {
      input: { title: 'A', amount: 1, companyId: adminCompany },
    });
    expect(own.code).toBe('OWNER_NOT_ELIGIBLE');
    const given = await gqlAs<{ createDeal: DealOut }>(admin, CREATE, {
      input: { title: 'A', amount: 1, companyId: adminCompany, ownerId: cebu.user.id },
    });
    expect(given.data!.createDeal.owner.id).toBe(cebu.user.id);
  });

  it('Viewer and Support Admin (read only) are FORBIDDEN', async () => {
    for (const roleKey of ['VIEWER', 'SUPPORT_ADMIN'] as const) {
      const who = await signedInAs(app(), roleKey);
      const res = await gqlAs(who, CREATE, {
        input: { title: 'V', amount: 1, companyId: rep.companyId },
      });
      expect(res.code, roleKey).toBe('FORBIDDEN');
    }
  });
});

describe('updateDeal', () => {
  it('edits fields at the expected version, bumps it and names the changed fields', async () => {
    const deal = await createAs(rep, { contactIds: [rep.contactId] });
    const input = {
      title: 'Renamed deal',
      amount: 30_000_000,
      companyId: rep.companyId,
      expectedCloseOn: null,
    };
    const res = await gqlAs<{ updateDeal: DealOut }>(rep, UPDATE, { id: deal.id, v: 1, input });
    expect(res.data!.updateDeal).toMatchObject({
      title: 'Renamed deal',
      amount: 30_000_000,
      version: 2,
    });
    expect(res.data!.updateDeal.contactIds).toEqual([rep.contactId]); // omitted = kept
    const tl = await gqlAs<Timeline>(rep, TIMELINE, { id: deal.id });
    expect(tl.data!.timeline.items[0]).toMatchObject({
      kind: 'DEAL_UPDATED',
      summary: 'Edited title, amount',
      meta: [{ key: 'fields', value: 'title,amount' }],
    });
    const stale = await gqlAs(rep, UPDATE, { id: deal.id, v: 1, input });
    expect(stale.code).toBe('VERSION_CONFLICT');
    expect(stale.errors[0]?.extensions.currentVersion).toBe(2);
  });

  it('an edit that changes nothing keeps the version and writes no entry', async () => {
    const deal = await createAs(rep);
    const input = { title: deal.title, amount: deal.amount, companyId: rep.companyId };
    const res = await gqlAs<{ updateDeal: DealOut }>(rep, UPDATE, { id: deal.id, v: 1, input });
    expect(res.data!.updateDeal.version).toBe(1);
    const tl = await gqlAs<Timeline>(rep, TIMELINE, { id: deal.id });
    expect(tl.data!.timeline.items.map((i) => i.kind)).toEqual(['DEAL_CREATED']);
  });

  it('keeps a linked contact the editor cannot read when the edit sends only the visible ones', async () => {
    const hidden = contacts.add('Lihim na Kontak', rep2.user.id);
    const deal = await createAs(manager, { ownerId: rep.user.id, contactIds: [rep.contactId] });
    const managerSees = await gqlAs<{ updateDeal: DealOut }>(manager, UPDATE, {
      id: deal.id,
      v: 1,
      input: {
        title: deal.title,
        amount: 1,
        companyId: rep.companyId,
        contactIds: [rep.contactId, hidden],
      },
    });
    expect(managerSees.data!.updateDeal.contactIds).toEqual([rep.contactId, hidden]);
    const repEdit = await gqlAs<{ updateDeal: DealOut }>(rep, UPDATE, {
      id: deal.id,
      v: 2,
      input: { title: deal.title, amount: 2, companyId: rep.companyId, contactIds: [] },
    });
    expect(repEdit.data!.updateDeal.contactIds).toEqual([hidden]);
    expect(repEdit.data!.updateDeal.contacts).toEqual([]);
  });

  it("another rep's deal is NOT_FOUND, not FORBIDDEN", async () => {
    const deal = await createAs(rep2);
    const input = { title: 'Mine now', amount: 1, companyId: rep.companyId };
    const res = await gqlAs(rep, UPDATE, { id: deal.id, v: 1, input });
    expect(res.code).toBe('NOT_FOUND');
  });
});
