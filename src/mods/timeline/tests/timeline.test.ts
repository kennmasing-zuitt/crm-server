import mongoose, { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import {
  CUSTOMER_ACTOR,
  type RecordRef,
  type RecordRefInput,
  type TimelineEntryInput,
} from '../../../core/ports.js';
import type { TimelineHook } from '../../../core/providers.js';
import { fakeContext } from '../../../test/contexts.js';
import { useTestDb } from '../../../test/harness.js';
import { TimelineEntryModel } from '../db/timelineEntry.model.js';
import { timelinePort } from '../index.js';
import { decodeCursor } from '../service/read.js';
import { readTimeline } from '../service/timeline.js';

useTestDb();

const oid = () => new Types.ObjectId().toHexString();
const ref = (type: RecordRef['type'], title: string): RecordRef => ({ type, id: oid(), title });
const actor = { id: oid(), name: 'Maria Santos' };
const keyOf = (r: RecordRefInput) => `${r.type}:${r.id}`;

const entry = (subject: RecordRef, refs: RecordRef[] = [], extra = {}): TimelineEntryInput => ({
  kind: 'NOTE_LOGGED',
  subject,
  refs,
  summary: 'Nag-log ng tala',
  ...extra,
});

async function inTransaction<T>(work: (session: mongoose.ClientSession) => Promise<T>) {
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(() => work(session));
  } finally {
    await session.endSession();
  }
}

/** A reader who may read exactly the refs in `readable`. */
function readerOf(readable: RecordRef[]) {
  const allowed = new Map(readable.map((r) => [keyOf(r), r]));
  return fakeContext({
    records: {
      canRead: async (r) => allowed.has(keyOf(r)),
      describe: async (refs) => refs.flatMap((r) => allowed.get(keyOf(r)) ?? []),
    },
  });
}

describe('ctx.timeline writer', () => {
  it('stores one entry per action, the subject first in refs, duplicates removed', async () => {
    const note = ref('ACTIVITY', 'Tawag kay G. Reyes');
    const deal = ref('DEAL', 'Reyes Hardware – 50 POS units');
    const contact = ref('CONTACT', 'Jose Reyes');
    const writer = timelinePort.writerFor(actor, []);
    const saved = await inTransaction((session) =>
      writer.add(entry(note, [deal, contact, deal, note]), { session }),
    );
    expect(saved.refs.map((r) => r.id)).toEqual([note.id, deal.id, contact.id]);
    expect(saved).toMatchObject({
      actorId: actor.id,
      actorName: 'Maria Santos',
      kind: 'NOTE_LOGGED',
    });
    expect(await TimelineEntryModel.countDocuments({ _id: saved.id })).toBe(1);
    // The same entry is on the timeline of every linked record.
    for (const r of [note, deal, contact]) {
      expect((await timelinePort.latestFor(r))?.id, r.type).toBe(saved.id);
    }
    expect(await timelinePort.latestFor({ type: 'DEAL', id: 'not-an-id' })).toBeNull();
  });

  it('the system actor (CUSTOMER_ACTOR) is stored with no account id; hooks and readers see it', async () => {
    const ticket = ref('TICKET', 'TCK-26-0000001-4 Refund');
    const seen: Array<string | null> = [];
    const hook: TimelineHook = async (stored) => void seen.push(stored.actorId);
    const writer = timelinePort.writerFor(CUSTOMER_ACTOR, [hook]);
    const saved = await inTransaction((session) =>
      writer.add(entry(ticket, [], { kind: 'TICKET_CSAT_RECEIVED' }), { session }),
    );
    expect(saved).toMatchObject({ actorId: null, actorName: 'Customer' });
    expect(seen).toEqual([null]);
    const raw = await TimelineEntryModel.findById(saved.id).lean();
    expect(raw?.actorId).toBeNull();
    const page = await readTimeline(readerOf([ticket]).ctx, ticket, 10);
    expect(page.items.map((i) => [i.kind, i.actorName])).toEqual([
      ['TICKET_CSAT_RECEIVED', 'Customer'],
    ]);
  });

  it('refuses unknown kinds, long summaries, more than 15 refs and nested meta', async () => {
    const writer = timelinePort.writerFor(actor, []);
    const subject = ref('CONTACT', 'Ana Cruz');
    const bad: TimelineEntryInput[] = [
      entry(subject, [], { kind: 'CONTACT_TELEPORTED' }),
      entry(subject, [], { summary: 'x'.repeat(201) }),
      entry(
        subject,
        Array.from({ length: 15 }, () => ref('DEAL', 'Deal')),
      ),
      entry(subject, [], { meta: { nested: { a: 1 } } as never }),
      entry({ ...subject, title: '' }),
    ];
    for (const input of bad) {
      await expect(inTransaction((session) => writer.add(input, { session }))).rejects.toThrow(
        /Timeline entry rejected/,
      );
    }
    expect(
      await TimelineEntryModel.countDocuments({ 'subject.id': new Types.ObjectId(subject.id) }),
    ).toBe(0);
  });

  it('hooks run inside the writer transaction: a failing hook leaves no entry', async () => {
    const seen: string[] = [];
    const hook: TimelineHook = async (saved, { session }) => {
      seen.push(saved.id);
      expect(session.inTransaction()).toBe(true);
    };
    const failing: TimelineHook = async () => {
      throw new Error('hook failed');
    };
    const subject = ref('DEAL', 'Mabuhay Foods');
    const ok = await inTransaction((session) =>
      timelinePort.writerFor(actor, [hook]).add(entry(subject), { session }),
    );
    expect(seen).toEqual([ok.id]);
    await expect(
      inTransaction((session) =>
        timelinePort.writerFor(actor, [hook, failing]).add(entry(subject), { session }),
      ),
    ).rejects.toThrow('hook failed');
    expect(
      await TimelineEntryModel.countDocuments({ 'subject.id': new Types.ObjectId(subject.id) }),
    ).toBe(1);
  });

  it('addMany inserts every entry and runs the hooks once per entry', async () => {
    const campaign = ref('CAMPAIGN', 'Pasko 2026');
    const contacts = Array.from({ length: 4 }, (_, i) => ref('CONTACT', `Kontak ${i}`));
    let calls = 0;
    const count = await inTransaction((session) =>
      timelinePort.writerFor(actor, [async () => void (calls += 1)]).addMany(
        contacts.map((c) => entry(campaign, [c], { kind: 'CAMPAIGN_SENT' })),
        { session },
      ),
    );
    expect(count).toBe(4);
    expect(calls).toBe(4);
  });
});

describe('timeline(ref) read', () => {
  it('a record outside the caller scope is NOT_FOUND, audited DENIED with reason SCOPE', async () => {
    const deal = ref('DEAL', 'Lihim na deal');
    const { ctx, events } = readerOf([]);
    await expect(readTimeline(ctx, deal, 30)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(events).toEqual([
      expect.objectContaining({
        outcome: 'DENIED',
        reason: 'SCOPE',
        category: 'SECURITY',
        targetId: deal.id,
      }),
    ]);
  });

  it('links the caller cannot read are hidden, and an unreadable subject is null', async () => {
    const contact = ref('CONTACT', 'Liza Bautista');
    const secretDeal = ref('DEAL', 'Deal ng ibang team');
    const ticket = ref('TICKET', 'Hindi gumagana ang printer');
    const writer = timelinePort.writerFor(actor, []);
    await inTransaction((session) => writer.add(entry(secretDeal, [contact, ticket]), { session }));
    const { ctx } = readerOf([contact, ticket]);
    const page = await readTimeline(ctx, contact, 30);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.subject).toBeNull();
    expect(page.items[0]?.refs.map((r) => r.type)).toEqual(['CONTACT', 'TICKET']);
    expect(page.items[0]?.refs.map((r) => r.id)).not.toContain(secretDeal.id);
  });

  it('pages newest first with a cursor; equal timestamps never repeat or skip', async () => {
    const company = ref('COMPANY', 'Santos Trading');
    const writer = timelinePort.writerFor(actor, []);
    const same = new Date('2026-12-30T02:00:00Z');
    await inTransaction((session) =>
      writer.addMany(
        Array.from({ length: 7 }, (_, i) =>
          entry(company, [], {
            kind: 'COMPANY_UPDATED',
            summary: `Pagbabago ${i}`,
            at: i < 4 ? same : new Date(same.getTime() + i * 60_000),
          }),
        ),
        { session },
      ),
    );
    const { ctx } = readerOf([company]);
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await readTimeline(ctx, company, 3, cursor);
      seen.push(...page.items.map((item) => item.summary));
      cursor = page.nextCursor ?? undefined;
      pages += 1;
    } while (cursor);
    expect(pages).toBe(3);
    expect(new Set(seen).size).toBe(7);
    expect(seen.slice(0, 3)).toEqual(['Pagbabago 6', 'Pagbabago 5', 'Pagbabago 4']);
    expect(() => decodeCursor('bm90LWEtY3Vyc29y')).toThrow(/Some fields need attention/);
  });

  it('meta values come back as strings; arrays joined', async () => {
    const deal = ref('DEAL', 'Bagong deal');
    await inTransaction((session) =>
      timelinePort.writerFor(actor, []).add(
        entry(deal, [], {
          kind: 'DEAL_UPDATED',
          meta: { fields: ['amount', 'closeDate'], amount: 150000, won: false, none: null },
        }),
        { session },
      ),
    );
    const { ctx } = readerOf([deal]);
    const [item] = (await readTimeline(ctx, deal, 30)).items;
    expect(item?.meta).toEqual([
      { key: 'fields', value: 'amount,closeDate' },
      { key: 'amount', value: '150000' },
      { key: 'won', value: 'false' },
      { key: 'none', value: null },
    ]);
  });
});
