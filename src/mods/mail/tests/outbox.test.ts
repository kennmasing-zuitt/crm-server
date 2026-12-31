import mongoose, { Types } from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';

import type { RecordProvider } from '../../../core/providers.js';
import { ownerInScope } from '../../../shared/authz/scope.js';
import { makeOutboxMessage } from '../../../test/factories/service.js';
import { useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs } from '../../../test/session.js';
import { mailPort } from '../index.js';

// One contact every outbox reader may read (contacts:read A); `unreadable` has no provider entry.
const readable = new Types.ObjectId();
const contacts: RecordProvider = {
  canRead: async (ctx, id) => id === String(readable) && ownerInScope(ctx, 'contacts:read', 'x'),
  describe: async (ctx, ids) =>
    (await ownerInScope(ctx, 'contacts:read', 'x'))
      ? ids.filter((id) => id === String(readable)).map((id) => ({ id, title: 'Liza Santos' }))
      : [],
};
const { app } = useTestApp({ records: { CONTACT: contacts } });

const OUTBOX = `query($source: OutboxSourceInput, $cursor: String, $first: Int) {
  outbox(source: $source, cursor: $cursor, first: $first) {
    items { id to toContact { id title } subject bodyText source { kind id } status createdAt }
    nextCursor } }`;
type Item = {
  id: string;
  to: string;
  toContact: { id: string; title: string } | null;
  source: { kind: string; id: string };
  status: string;
};
type Page = { outbox: { items: Item[]; nextCursor: string | null } };

const campaign = new Types.ObjectId();
const ticket = new Types.ObjectId();

async function send(messages: Parameters<typeof mailPort.send>[0]) {
  const session = await mongoose.startSession();
  try {
    let ids: string[] = [];
    await session.withTransaction(async () => {
      ids = await mailPort.send(messages, { session });
    });
    return ids;
  } finally {
    await session.endSession();
  }
}

beforeAll(async () => {
  await makeOutboxMessage({ to: 'old@example.ph', source: { kind: 'CSAT', id: ticket } });
});

describe('mailPort.send (stub adapter)', () => {
  it('stores every message HELD inside the caller transaction, ids in input order', async () => {
    const ids = await send([
      {
        to: 'Liza.Santos@Example.PH',
        toContactId: String(readable),
        subject: 'Bagong taon, bagong alok',
        bodyText: 'Our January rates are ready.',
        source: { kind: 'CAMPAIGN', id: String(campaign) },
      },
      {
        to: 'b@example.ph',
        subject: 'Hi',
        bodyText: 'Text',
        source: { kind: 'CAMPAIGN', id: String(campaign) },
      },
    ]);
    expect(ids).toHaveLength(2);
    const rows = await mongoose.connection
      .collection('outbox_messages')
      .find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } })
      .toArray();
    const byId = new Map(rows.map((r) => [String(r._id), r]));
    expect(byId.get(ids[0]!)).toMatchObject({ to: 'liza.santos@example.ph', status: 'HELD' });
    expect(byId.get(ids[1]!)?.toContactId).toBeUndefined();
  });

  it('a message over a limit rejects the batch and the transaction stores nothing', async () => {
    const before = await mongoose.connection.collection('outbox_messages').countDocuments();
    const ok = {
      to: 'a@example.ph',
      subject: 'Hi',
      bodyText: 'Text',
      source: { kind: 'CSAT' as const, id: String(ticket) },
    };
    await expect(send([ok, { ...ok, subject: 's'.repeat(161) }])).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      extra: {
        fields: [
          { path: 'messages.1.subject', rule: 'too_long', message: 'At most 160 characters.' },
        ],
      },
    });
    await expect(send([{ ...ok, to: 'not an email' }])).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(await mongoose.connection.collection('outbox_messages').countDocuments()).toBe(before);
  });
});

describe('outbox query', () => {
  it('newest first, every status HELD, toContact only when readable', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    const res = await gqlAs<Page>(admin, OUTBOX, {});
    expect(res.errors).toEqual([]);
    const items = res.data!.outbox.items;
    expect(items.map((i) => i.to)).toEqual([
      'b@example.ph',
      'liza.santos@example.ph',
      'old@example.ph',
    ]);
    expect(items.every((i) => i.status === 'HELD')).toBe(true);
    expect(items[1]?.toContact).toEqual({ id: String(readable), title: 'Liza Santos' });
    expect(items[2]?.toContact).toBeNull();
  });

  it('narrows to one source and pages by cursor', async () => {
    const marketing = await signedInAs(app(), 'MARKETING');
    const csat = await gqlAs<Page>(marketing, OUTBOX, {
      source: { kind: 'CSAT', id: String(ticket) },
    });
    expect(csat.data?.outbox.items.map((i) => i.source)).toEqual([
      { kind: 'CSAT', id: String(ticket) },
    ]);
    const first = await gqlAs<Page>(marketing, OUTBOX, { first: 2 });
    expect(first.data?.outbox.items).toHaveLength(2);
    const rest = await gqlAs<Page>(marketing, OUTBOX, {
      first: 2,
      cursor: first.data?.outbox.nextCursor,
    });
    expect(rest.data?.outbox).toMatchObject({
      items: [{ to: 'old@example.ph' }],
      nextCursor: null,
    });
    const broken = await gqlAs<Page>(marketing, OUTBOX, { cursor: '!!' });
    expect(broken.errors[0]?.extensions.fields).toEqual([
      { path: 'cursor', rule: 'invalid', message: 'Not a valid value.' },
    ]);
  });

  it('Support Admin sees recipient addresses masked like every contact email', async () => {
    const supportAdmin = await signedInAs(app(), 'SUPPORT_ADMIN');
    const res = await gqlAs<Page>(supportAdmin, OUTBOX, {});
    expect(res.data?.outbox.items.map((i) => i.to)).toEqual([
      'b•••@example.ph',
      'l•••@example.ph',
      'o•••@example.ph',
    ]);
  });

  it('roles without outbox:read are refused at the gate', async () => {
    for (const role of ['SALES_MANAGER', 'SALES_REP', 'SUPPORT_AGENT', 'VIEWER'] as const) {
      const who = await signedInAs(
        app(),
        role,
        role.startsWith('SALES') ? { fields: { team: 'NCR' } } : {},
      );
      expect((await gqlAs<Page>(who, OUTBOX, {})).code, role).toBe('FORBIDDEN');
    }
  });
});
