import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import { useTestDb } from '../../../test/harness.js';
import { manilaInstant } from '../../../shared/time/manila.js';
import { RefCounterModel } from '../../../shared/refs/index.js';
import { TicketModel } from '../db/ticket.model.js';
import { TicketMessageModel } from '../db/ticketMessage.model.js';
import { assignTicket } from '../service/assign.js';
import { openTicket } from '../service/open.js';
import { replyToTicket } from '../service/reply.js';
import { setRoutingPool } from '../service/routing.js';
import { closeTicket, setTicketStatus } from '../service/status.js';
import { fakeDeps, fakeRecords, writeCaller } from './helpers.js';

useTestDb();

const KEYS = ['tickets:read', 'tickets:write', 'tickets:assign'];
const FRIDAY_5PM = manilaInstant('2026-12-04', '17:00');

function setup(now = FRIDAY_5PM) {
  const records = fakeRecords();
  const w = writeCaller(KEYS, records);
  const deps = fakeDeps(now, w.captured);
  const contactId = records.add('Ligaya Ramos');
  const companyId = records.add('Ramos Hardware Inc.');
  const input = {
    subject: 'Hindi makapag-login',
    description: 'Portal rejects my password.',
    contactId,
    priority: 'HIGH' as const,
  };
  return { ...w, deps, contactId, companyId, input };
}

describe('openTicket', () => {
  it('allocates a TCK ref, sets the SLA due time and writes TICKET_OPENED in the same transaction', async () => {
    const s = setup();
    const ticket = await openTicket(s.ctx, { ...s.input, companyId: s.companyId }, s.deps);
    expect(ticket.ref).toMatch(/^TCK-26-\d{7}-\d$/);
    expect(ticket.status).toBe('NEW');
    expect(ticket.firstResponseDueAt).toEqual(manilaInstant('2026-12-07', '12:00'));
    expect(ticket.slaState).toBe('ON_TRACK');
    expect(ticket.contact).toEqual({ type: 'CONTACT', id: s.contactId, title: 'Ligaya Ramos' });
    expect(ticket.company?.title).toBe('Ramos Hardware Inc.');
    expect(ticket.assignee).toBeNull();
    const [entry] = s.captured.entries;
    expect(entry?.kind).toBe('TICKET_OPENED');
    expect(entry?.meta).toEqual({ ref: ticket.ref, priority: 'HIGH' });
    expect(entry?.refs.map((r) => r.type)).toEqual(['CONTACT', 'COMPANY']);
    const stored = await TicketModel.findById(ticket.id).lean();
    expect(stored?.searchTokens).toContain(ticket.ref.toLowerCase());
    expect(stored?.searchTokens).toContain('hindi');
  });

  it('refuses a contact the caller cannot read (VALIDATION_ERROR on input.contactId)', async () => {
    const s = setup();
    await expect(
      openTicket(s.ctx, { ...s.input, contactId: new Types.ObjectId().toString() }, s.deps),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      extra: { fields: [{ path: 'input.contactId' }] },
    });
  });

  it("defaults the company to the contact's company (companyIdOf), when the caller may read it", async () => {
    const s = setup();
    const deps = {
      ...s.deps,
      contacts: { ...s.deps.contacts, companyIdOf: async () => s.companyId },
    };
    const ticket = await openTicket(s.ctx, s.input, deps);
    expect(ticket.company).toEqual({
      type: 'COMPANY',
      id: s.companyId,
      title: 'Ramos Hardware Inc.',
    });
    expect(String((await TicketModel.findById(ticket.id).lean())?.companyId)).toBe(s.companyId);
    expect(s.captured.entries[0]?.refs.map((r) => r.type)).toEqual(['CONTACT', 'COMPANY']);
    // A company outside the caller's scope is left off, not refused (the caller did not name it).
    const hidden = new Types.ObjectId().toString();
    const other = { ...deps, contacts: { ...deps.contacts, companyIdOf: async () => hidden } };
    const quiet = await openTicket(s.ctx, s.input, other);
    expect(quiet.company).toBeNull();
    expect((await TicketModel.findById(quiet.id).lean())?.companyId).toBeUndefined();
  });

  it('a failure after allocation rolls the counter back with the ticket (no gap, no ticket)', async () => {
    const s = setup(manilaInstant('2026-06-01', '10:00'));
    const year = await RefCounterModel.findById('ref:TCK:2026').lean();
    const failing = {
      ...s.ctx,
      timeline: {
        ...s.ctx.timeline,
        add: async () => {
          throw new Error('boom');
        },
      },
    };
    await expect(openTicket(failing, s.input, s.deps)).rejects.toThrow('boom');
    expect((await RefCounterModel.findById('ref:TCK:2026').lean())?.seq).toBe(year?.seq);
    expect(
      await TicketModel.countDocuments({ subject: s.input.subject, createdAt: s.deps.clock.now }),
    ).toBe(0);
  });
});

describe('round robin', () => {
  const agents = (ids: string[], disabled: string[] = []) => ({
    describe: async (list: readonly string[]) =>
      list
        .filter((id) => ids.includes(id))
        .map((id) => ({
          id,
          name: `Agent ${id.slice(-3)}`,
          email: `${id}@crm.local`,
          roleKey: 'SUPPORT_AGENT' as const,
          status: disabled.includes(id) ? ('DISABLED' as const) : ('ACTIVE' as const),
          team: null,
        })),
    refsOf: async (list: readonly string[]) =>
      list.map((id) => ({ id, name: `Agent ${id.slice(-3)}` })),
    refOf: async () => null,
  });

  it('rotates over the pool, skips disabled agents and writes TICKET_ASSIGNED', async () => {
    const s = setup();
    const [a, b, c] = [1, 2, 3].map(() => new Types.ObjectId().toString()) as [
      string,
      string,
      string,
    ];
    await setRoutingPool([a, b, c], { ...s.deps, users: agents([a, b, c]) });
    // b is disabled after joining the pool.
    const deps = { ...s.deps, users: agents([a, b, c], [b]) };
    const got: string[] = [];
    for (let i = 0; i < 4; i += 1) got.push((await openTicket(s.ctx, s.input, deps)).assignee!.id);
    expect(got).toEqual([a, c, a, c]);
    expect(s.captured.entries.filter((e) => e.kind === 'TICKET_ASSIGNED')).toHaveLength(4);
  });

  it('tickets opened at once each get their own turn (6 tickets, 3 agents -> 2 each)', async () => {
    const s = setup();
    const ids = [1, 2, 3].map(() => new Types.ObjectId().toString());
    const deps = { ...s.deps, users: agents(ids) };
    await setRoutingPool(ids, deps);
    const made = await Promise.all([...Array(6)].map(() => openTicket(s.ctx, s.input, deps)));
    const counts = ids.map((id) => made.filter((t) => t.assignee?.id === id).length);
    expect(counts).toEqual([2, 2, 2]);
    expect(new Set(made.map((t) => t.ref)).size).toBe(6);
  });

  it('refuses a pool member who is not an active agent (AGENT_NOT_ELIGIBLE)', async () => {
    const s = setup();
    const a = new Types.ObjectId().toString();
    await expect(setRoutingPool([a], { ...s.deps, users: agents([a], [a]) })).rejects.toMatchObject(
      {
        code: 'AGENT_NOT_ELIGIBLE',
      },
    );
  });

  it('an empty pool leaves the ticket unassigned', async () => {
    const s = setup();
    await setRoutingPool([], s.deps);
    expect((await openTicket(s.ctx, s.input, s.deps)).assignee).toBeNull();
  });
});

describe('replies, status and close', () => {
  it('an internal note leaves NEW alone; the first public reply sets firstRespondedAt and OPEN', async () => {
    const s = setup();
    const t = await openTicket(s.ctx, s.input, s.deps);
    s.deps.clock.now = manilaInstant('2026-12-07', '09:30');
    const noted = await replyToTicket(
      s.ctx,
      { id: t.id, body: 'Check SSO logs', public: false },
      s.deps,
    );
    expect(noted.ticket.status).toBe('NEW');
    expect(noted.ticket.firstRespondedAt).toBeNull();
    const replied = await replyToTicket(
      s.ctx,
      { id: t.id, body: 'Please try again now.', public: true },
      s.deps,
    );
    expect(replied.ticket.status).toBe('OPEN');
    expect(replied.ticket.firstRespondedAt).toEqual(manilaInstant('2026-12-07', '09:30'));
    expect(replied.ticket.slaState).toBe('MET');
    expect(replied.ticket.version).toBe(t.version + 1);
    s.deps.clock.now = manilaInstant('2026-12-07', '15:00');
    const again = await replyToTicket(s.ctx, { id: t.id, body: 'Any luck?', public: true }, s.deps);
    expect(again.ticket.firstRespondedAt).toEqual(manilaInstant('2026-12-07', '09:30'));
    expect(again.messages.map((m) => [m.public, m.author.id])).toEqual([
      [false, s.principal.id],
      [true, s.principal.id],
      [true, s.principal.id],
    ]);
    expect(s.captured.entries.map((e) => e.kind)).toEqual([
      'TICKET_OPENED',
      'TICKET_NOTE_ADDED',
      'TICKET_REPLIED',
      'TICKET_REPLIED',
    ]);
  });

  it('setTicketStatus checks the version and refuses CLOSED; closeTicket then refuses everything', async () => {
    const s = setup();
    const t = await openTicket(s.ctx, s.input, s.deps);
    await expect(
      setTicketStatus(s.ctx, { id: t.id, status: 'CLOSED', expectedVersion: 1 }, s.deps),
    ).rejects.toMatchObject({ code: 'TICKET_STATE' });
    const pending = await setTicketStatus(
      s.ctx,
      { id: t.id, status: 'PENDING', expectedVersion: 1 },
      s.deps,
    );
    expect([pending.status, pending.version]).toEqual(['PENDING', 2]);
    await expect(
      setTicketStatus(s.ctx, { id: t.id, status: 'OPEN', expectedVersion: 1 }, s.deps),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT', extra: { currentVersion: 2 } });
    const closed = await closeTicket(s.ctx, { id: t.id, expectedVersion: 2 }, s.deps);
    expect(closed.status).toBe('CLOSED');
    expect(closed.closedAt).toEqual(FRIDAY_5PM);
    await expect(
      replyToTicket(s.ctx, { id: t.id, body: 'x', public: true }, s.deps),
    ).rejects.toMatchObject({ code: 'TICKET_STATE' });
    await expect(
      setTicketStatus(s.ctx, { id: t.id, status: 'OPEN', expectedVersion: 3 }, s.deps),
    ).rejects.toMatchObject({ code: 'TICKET_STATE' });
    await expect(
      closeTicket(s.ctx, { id: t.id, expectedVersion: 3 }, s.deps),
    ).rejects.toMatchObject({ code: 'TICKET_STATE' });
    const meta = s.captured.entries.find((e) => e.kind === 'TICKET_STATUS_CHANGED')?.meta;
    expect(meta).toEqual({ ref: t.ref, from: 'NEW', to: 'PENDING' });
    expect(await TicketMessageModel.countDocuments({ ticketId: t.id })).toBe(0);
  });

  it('assignTicket takes active agents only and records the change', async () => {
    const s = setup();
    const t = await openTicket(s.ctx, s.input, s.deps);
    const agent = new Types.ObjectId().toString();
    const users = {
      describe: async (ids: readonly string[]) =>
        ids
          .filter((id) => id === agent)
          .map((id) => ({
            id,
            name: 'Joy Navarro',
            email: 'j@crm.local',
            roleKey: 'SUPPORT_AGENT' as const,
            status: 'ACTIVE' as const,
            team: null,
          })),
      refsOf: async (ids: readonly string[]) => ids.map((id) => ({ id, name: 'Joy Navarro' })),
      refOf: async () => null,
    };
    const deps = { ...s.deps, users };
    await expect(
      assignTicket(s.ctx, { id: t.id, assigneeId: new Types.ObjectId().toString() }, deps),
    ).rejects.toMatchObject({ code: 'AGENT_NOT_ELIGIBLE' });
    const done = await assignTicket(s.ctx, { id: t.id, assigneeId: agent }, deps);
    expect(done.assignee).toEqual({ id: agent, name: 'Joy Navarro' });
    expect(s.captured.entries.at(-1)?.meta).toEqual({ ref: t.ref, assigneeId: agent });
  });
});
