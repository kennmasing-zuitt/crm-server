import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';

import { makeCaller, makeTimelineEntry, unknownId } from '../../../test/factories/callers.js';
import { makeCompany } from '../../../test/factories/people.js';
import { useTestDb } from '../../../test/harness.js';
import { ContactModel } from '../db/contact.model.js';
import { contactsPort } from '../index.js';
import { contactOf } from './people.js';

useTestDb();

async function hook(entry: ReturnType<typeof makeTimelineEntry>) {
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(() => contactsPort.onTimeline(entry, { session }));
  } finally {
    await session.endSession();
  }
}

describe('contactsPort.companyIdOf (not caller-scoped)', () => {
  it('answers the company of any contact, archived included; null when none or unknown', async () => {
    const company = await makeCompany();
    const at = await contactOf(unknownId(), { companyId: company.doc._id, archived: true });
    const alone = await contactOf(unknownId());
    expect(await contactsPort.companyIdOf(at.id)).toBe(company.id);
    expect(await contactsPort.companyIdOf(alone.id)).toBeNull();
    expect(await contactsPort.companyIdOf(unknownId())).toBeNull();
    expect(await contactsPort.companyIdOf('not-an-id')).toBeNull();
  });
});

describe('contactsPort record provider and search', () => {
  it('canRead and describe follow the caller scope; describe keeps input order', async () => {
    const own = makeCaller(['contacts:read'], 'OWN');
    const mine = await contactOf(own.principal.id);
    const theirs = await contactOf(unknownId(), { archived: true });
    expect(await contactsPort.canRead(own.caller, mine.id)).toBe(true);
    expect(await contactsPort.canRead(own.caller, theirs.id)).toBe(false);
    const all = makeCaller(['contacts:read']).caller;
    expect(await contactsPort.canRead(all, theirs.id)).toBe(true);
    const titles = await contactsPort.describe(all, [theirs.id, unknownId(), mine.id]);
    expect(titles.map((t) => t.id)).toEqual([theirs.id, mine.id]);
    expect(titles[1]!.title).toBe(`${mine.doc.name.given} ${mine.doc.name.family}`);
    expect(await contactsPort.describe(own.caller, [theirs.id, mine.id])).toHaveLength(1);
  });

  it('search matches name, email and phone prefixes, at most 8, never archived', async () => {
    const { caller, principal } = makeCaller(['contacts:read', 'companies:read']);
    for (let i = 0; i < 10; i += 1)
      await contactOf(principal.id, { name: { given: 'Divina', family: `Lacson ${i}` } });
    await contactOf(principal.id, {
      name: { given: 'Divina', family: 'Archived' },
      archived: true,
    });
    const hits = await contactsPort.search(caller, 'divina', 8);
    expect(hits).toHaveLength(8);
    expect(hits.every((h) => h.type === 'CONTACT' && h.title.startsWith('Divina'))).toBe(true);
    const one = await contactOf(principal.id, {
      phone: '+639201234567',
      email: 'noel.sison@agos.ph',
    });
    for (const q of ['0920 123', '+63920123', '9201234567', 'noel.sison@ag']) {
      expect(
        (await contactsPort.search(caller, q, 8)).map((h) => h.id),
        q,
      ).toEqual([one.id]);
    }
  });

  it('emailsFor keeps input order and leaves out archived, unknown and email-less contacts', async () => {
    const a = await contactOf(unknownId());
    const b = await contactOf(unknownId());
    const archived = await contactOf(unknownId(), { archived: true });
    const none = await contactOf(unknownId(), { email: undefined });
    const out = await contactsPort.emailsFor([b.id, archived.id, none.id, unknownId(), a.id, b.id]);
    expect(out.map((r) => r.contactId)).toEqual([b.id, a.id]);
    expect(out[0]).toEqual({
      contactId: b.id,
      email: b.doc.email,
      name: `${b.doc.name.given} ${b.doc.name.family}`,
    });
  });

  it('companyIdsWhere answers through companies', async () => {
    const bpo = await makeCompany({ industry: 'BPO' });
    const ids = await contactsPort.companyIdsWhere({
      field: 'industry',
      op: 'EQ',
      values: ['BPO'],
    });
    expect(ids).toEqual([bpo.id]);
  });
});

describe('contactsPort.segmentQuery', () => {
  it('counts non-archived matches and returns the first ids by family name', async () => {
    const tag = `seg-${Date.now()}`;
    const ids: string[] = [];
    for (const family of ['Yap', 'Agustin', 'Mercado']) {
      ids.push(
        (await contactOf(unknownId(), { tags: [tag], name: { given: 'Arnel', family } })).id,
      );
    }
    await contactOf(unknownId(), { tags: [tag], archived: true });
    await contactOf(unknownId(), {
      tags: [tag],
      email: undefined,
      name: { given: 'Arnel', family: 'Zz' },
    });
    const result = await contactsPort.segmentQuery({ tags: tag }, { limit: 2 });
    expect(result).toEqual({ total: 4, ids: [ids[1], ids[2]] });
    expect(await contactsPort.segmentQuery({ tags: tag }, { limit: 0, withEmail: true })).toEqual({
      total: 3,
      ids: [],
    });
    const regex = await contactsPort.segmentQuery(
      { tags: tag, jobTitle: { $regex: '^operations', $options: 'i' } },
      { limit: 10 },
    );
    expect(regex.total).toBe(4);
  });

  it('refuses anything outside the whitelist', async () => {
    const bad: Record<string, unknown>[] = [
      { $where: 'this.archived' },
      { $expr: { $eq: ['$city', '$province'] } },
      { 'name.family': 'Cruz' },
      { passwordHash: { $exists: true } },
      { city: { $function: { body: 'x', args: [], lang: 'js' } } },
      { city: { $regex: { $gt: '' } } },
      { city: { $regex: 'a', $options: 'x' } },
      { city: { nested: 'object' } },
      { $or: [] },
      { $or: [{ $where: '1' }] },
    ];
    for (const filter of bad) {
      await expect(
        contactsPort.segmentQuery(filter, { limit: 1 }),
        JSON.stringify(filter),
      ).rejects.toMatchObject({
        code: 'SEGMENT_RULE_INVALID',
      });
    }
  });
});

describe('contactsPort.onTimeline', () => {
  it('a customer touch moves lastActivityAt forward only; other kinds do nothing', async () => {
    const contact = await contactOf(unknownId());
    const ref = { type: 'CONTACT' as const, id: contact.id, title: 'x' };
    const at = new Date(Date.UTC(2026, 11, 28, 2));
    await hook(makeTimelineEntry({ kind: 'CALL_LOGGED', refs: [ref], at }));
    expect((await ContactModel.findById(contact.id).lean())?.lastActivityAt).toEqual(at);
    await hook(
      makeTimelineEntry({ kind: 'NOTE_LOGGED', refs: [ref], at: new Date(at.getTime() - 1000) }),
    );
    await hook(
      makeTimelineEntry({ kind: 'TASK_CREATED', refs: [ref], at: new Date(at.getTime() + 1000) }),
    );
    expect((await ContactModel.findById(contact.id).lean())?.lastActivityAt).toEqual(at);
    expect((await ContactModel.findById(contact.id).lean())?.version).toBe(1);
  });
});
