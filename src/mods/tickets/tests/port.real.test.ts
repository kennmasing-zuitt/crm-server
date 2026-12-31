import { readFileSync } from 'node:fs';

import mongoose, { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import type { RecordRefInput } from '../../../core/ports.js';
import {
  makeCaller,
  makeKeylessCaller,
  makeTimelineEntry,
} from '../../../test/factories/callers.js';
import { makeTicket, makeTicketMessage } from '../../../test/factories/service.js';
import { useTestDb } from '../../../test/harness.js';
import { manilaInstant } from '../../../shared/time/manila.js';
import { TicketModel } from '../db/ticket.model.js';
import { ticketsPort } from '../index.js';
import { breachingFor, stats, TOUCH_KINDS } from '../service/port.js';
import { ticketDetail } from '../service/read.js';
import { closeTicket } from '../service/status.js';
import { fakeDeps, writeCaller } from './helpers.js';

useTestDb();

const reader = () => makeCaller(['tickets:read']).caller;

describe('ticketsPort with tickets', () => {
  it('canRead / describe answer for readable tickets, in input order', async () => {
    const a = await makeTicket({ subject: 'Printer jam' });
    const b = await makeTicket({ subject: 'Billing question' });
    expect(await ticketsPort.canRead(reader(), a.id)).toBe(true);
    expect(await ticketsPort.canRead(makeKeylessCaller().caller, a.id)).toBe(false);
    expect(await ticketsPort.describe(reader(), [b.id, 'bad', a.id])).toEqual([
      { id: b.id, title: `${b.doc.ref} Billing question` },
      { id: a.id, title: `${a.doc.ref} Printer jam` },
    ]);
  });

  it('search matches the ref or a subject word prefix, at most `first`', async () => {
    const t = await makeTicket({
      subject: 'Warranty claim',
      searchTokens: ['tck-26-0099999-0', 'warranty', 'claim'],
    });
    const hits = await ticketsPort.search(reader(), 'warr', 8);
    expect(hits).toContainEqual({
      type: 'TICKET',
      id: t.id,
      title: `${t.doc.ref} Warranty claim`,
      subtitle: 'New',
    });
    expect(await ticketsPort.search(reader(), 'tck-26-00999', 8)).toHaveLength(1);
    expect(await ticketsPort.search(reader(), 'arranty', 8)).toEqual([]);
    expect(await ticketsPort.search(reader(), '.*', 8)).toEqual([]);
  });

  it('breachingFor lists open unanswered BREACHED/AT_RISK tickets, earliest due first', async () => {
    await TicketModel.deleteMany({});
    const now = manilaInstant('2026-12-07', '11:30');
    const late = await makeTicket({ firstResponseDueAt: manilaInstant('2026-12-07', '10:00') });
    const soon = await makeTicket({ firstResponseDueAt: manilaInstant('2026-12-07', '12:00') });
    await makeTicket({ firstResponseDueAt: manilaInstant('2026-12-07', '16:00') });
    await makeTicket({
      firstResponseDueAt: manilaInstant('2026-12-07', '09:00'),
      status: 'RESOLVED',
    });
    await makeTicket({
      firstResponseDueAt: manilaInstant('2026-12-07', '09:00'),
      firstRespondedAt: now,
    });
    const deps = fakeDeps(now, { entries: [], mail: [] });
    const got = await breachingFor(reader(), 50, deps);
    expect(got.map((t) => [t.id, t.slaState])).toEqual([
      [late.id, 'BREACHED'],
      [soon.id, 'AT_RISK'],
    ]);
    expect(await breachingFor(makeKeylessCaller().caller, 50, deps)).toEqual([]);
  });

  it('messagesFor starts with the opening request, then the thread oldest first; [] when unreadable', async () => {
    const t = await makeTicket({ description: 'Hindi ako maka-login sa portal.' });
    await makeTicketMessage({
      ticketId: t.doc._id,
      at: new Date(Date.UTC(2026, 11, 2)),
      public: false,
    });
    await makeTicketMessage({ ticketId: t.doc._id, at: new Date(Date.UTC(2026, 11, 1)) });
    const thread = await ticketsPort.messagesFor(reader(), t.id);
    expect(thread.map((m) => m.public)).toEqual([true, true, false]);
    // The contact is not readable by this caller: the author is named "Customer".
    expect(thread[0]).toEqual({
      id: t.id,
      at: t.doc.createdAt,
      author: { id: String(t.doc.contactId), name: 'Customer' },
      body: 'Hindi ako maka-login sa portal.',
      public: true,
    });
    expect(thread[1]!.at.getTime()).toBeLessThan(thread[2]!.at.getTime());
    const named = {
      ...reader(),
      records: {
        canRead: async () => true,
        describe: async (refs: readonly RecordRefInput[]) =>
          refs.map((r) => ({ ...r, title: 'Ligaya Ramos' })),
      },
    };
    expect((await ticketsPort.messagesFor(named, t.id))[0]!.author.name).toBe('Ligaya Ramos');
    expect(await ticketsPort.messagesFor(makeKeylessCaller().caller, t.id)).toEqual([]);
  });

  it('stats counts opened, SLA due/met and CSAT in a Manila date range', async () => {
    await TicketModel.deleteMany({});
    const day = (d: string, t = '10:00') => manilaInstant(d, t);
    await makeTicket({
      createdAt: day('2026-11-02'),
      firstResponseDueAt: day('2026-11-02', '14:00'),
      firstRespondedAt: day('2026-11-02', '11:00'),
      csat: { score: 5, at: day('2026-11-05') },
    });
    await makeTicket({
      createdAt: day('2026-11-03'),
      firstResponseDueAt: day('2026-11-03', '14:00'),
      firstRespondedAt: day('2026-11-04'),
      csat: { score: 2, at: day('2026-11-06') },
    });
    await makeTicket({
      createdAt: day('2026-11-04'),
      firstResponseDueAt: day('2026-11-04', '14:00'),
    });
    await makeTicket({
      createdAt: day('2026-12-01'),
      firstResponseDueAt: day('2026-12-01', '14:00'),
    });
    expect(await stats({ start: '2026-11-01', end: '2026-11-30' }, day('2026-12-10'))).toEqual({
      opened: 3,
      slaDue: 3,
      slaMet: 1,
      csatCount: 2,
      csatSum: 7,
    });
    expect(
      await stats({ start: '2026-11-04', end: '2026-11-04' }, day('2026-11-04', '12:00')),
    ).toEqual({ opened: 1, slaDue: 0, slaMet: 0, csatCount: 0, csatSum: 0 });
  });

  it('onTimeline moves lastActivityAt forward only, for touch kinds only', async () => {
    const t = await makeTicket({ lastActivityAt: new Date(Date.UTC(2026, 11, 28, 1)) });
    const ref = { type: 'TICKET' as const, id: t.id, title: 'x' };
    const session = await mongoose.startSession();
    try {
      await ticketsPort.onTimeline(
        makeTimelineEntry({
          kind: 'TICKET_ASSIGNED',
          refs: [ref],
          at: new Date(Date.UTC(2026, 11, 29)),
        }),
        { session },
      );
      expect((await TicketModel.findById(t.id).lean())?.lastActivityAt).toEqual(
        new Date(Date.UTC(2026, 11, 28, 1)),
      );
      await ticketsPort.onTimeline(
        makeTimelineEntry({
          kind: 'TICKET_REPLIED',
          refs: [ref],
          at: new Date(Date.UTC(2026, 11, 29)),
        }),
        { session },
      );
      await ticketsPort.onTimeline(
        makeTimelineEntry({
          kind: 'CALL_LOGGED',
          refs: [ref],
          at: new Date(Date.UTC(2026, 11, 27)),
        }),
        { session },
      );
      expect((await TicketModel.findById(t.id).lean())?.lastActivityAt).toEqual(
        new Date(Date.UTC(2026, 11, 29)),
      );
    } finally {
      await session.endSession();
    }
  });

  it('TOUCH_KINDS equals the activity kinds of contract/timeline-kinds.json', () => {
    const contract = JSON.parse(readFileSync('contract/timeline-kinds.json', 'utf8')) as {
      kinds: Array<{ kind: string; activity: boolean }>;
    };
    expect([...TOUCH_KINDS].sort()).toEqual(
      contract.kinds
        .filter((k) => k.activity)
        .map((k) => k.kind)
        .sort(),
    );
  });
});

describe('scope: a ticket outside the caller scope behaves as unknown', () => {
  it('an OWN-scoped caller gets NOT_FOUND (audited SCOPE) for a ticket assigned to someone else', async () => {
    const mine = makeCaller(['tickets:read', 'tickets:write'], 'OWN');
    const other = await makeTicket({ assigneeId: new Types.ObjectId() });
    const own = await makeTicket({ assigneeId: new Types.ObjectId(mine.principal.id) });
    const deps = fakeDeps(new Date(), { entries: [], mail: [] });
    await expect(ticketDetail(mine.caller, other.id, deps)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(mine.events.at(-1)).toMatchObject({ outcome: 'DENIED', reason: 'SCOPE' });
    expect((await ticketDetail(mine.caller, own.id, deps)).ticket.id).toBe(own.id);
    expect(await ticketsPort.canRead(mine.caller, other.id)).toBe(false);
    const w = writeCaller(['tickets:read', 'tickets:write'], undefined, 'OWN');
    await expect(
      closeTicket(w.ctx, { id: other.id, expectedVersion: 1 }, deps),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await TicketModel.findById(other.id).lean())?.status).toBe('NEW');
  });
});
