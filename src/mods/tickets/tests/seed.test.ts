import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';

import type { TimelineEntryInput } from '../../../core/ports.js';
import { seedContext } from '../../../seed/context.js';
import { useTestDb } from '../../../test/harness.js';
import { companiesModule } from '../../companies/index.js';
import { contactsModule } from '../../contacts/index.js';
import { manilaInstant } from '../../../shared/time/manila.js';
import { TicketModel } from '../db/ticket.model.js';
import { TicketMessageModel } from '../db/ticketMessage.model.js';
import { TicketRoutingModel } from '../db/ticketRouting.model.js';
import { seed } from '../seed.js';
import { slaFilter, slaStateOf } from '../service/sla.js';

useTestDb();

/** The real SeedContext (live describe as the seed caller); timeline writes are recorded. */
function recordingContext(now: Date) {
  const entries: Array<TimelineEntryInput & { actor: string; actorId: string | null }> = [];
  const base = {
    demoPassword: 'x'.repeat(12),
    totpRoot: 'r'.repeat(16),
    now,
    log: () => {},
    secret: () => {},
  };
  const ctx = {
    ...seedContext(base),
    timelineAs: (actor: { id: string | null; name: string }) => ({
      add: async (entry: TimelineEntryInput) => {
        entries.push({ ...entry, actor: actor.name, actorId: actor.id });
        return entry as never;
      },
      addMany: async () => 0,
    }),
  };
  return { ctx, entries };
}

describe('tickets seed', () => {
  // A Thursday-evening holiday on purpose: the seed must not depend on a business day.
  const now = manilaInstant('2026-12-31', '19:45');

  it('refuses to run before the contacts seed (fewer contacts than tickets)', async () => {
    const { ctx } = recordingContext(now);
    await expect(seed(ctx)).rejects.toThrow('tickets seed: needs 45 seeded contacts, found 0.');
  });

  it('writes 45 tickets: 5 breaching, 10 closed with CSAT, the rest on time; and the 3-agent pool', async () => {
    const people = recordingContext(now);
    await companiesModule.seed!(people.ctx);
    await contactsModule.seed!(people.ctx);
    const { ctx, entries } = recordingContext(now);
    await seed(ctx);
    const all = await TicketModel.find().lean();
    expect(all).toHaveLength(45);
    expect(new Set(all.map((t) => t.ref)).size).toBe(45);
    expect(all.every((t) => /^TCK-26-\d{7}-\d$/.test(t.ref))).toBe(true);
    const states = all.map((t) => slaStateOf(t, now));
    expect(states.filter((s) => s === 'BREACHED')).toHaveLength(5);
    expect(await TicketModel.countDocuments(slaFilter('BREACHED', now))).toBe(5);
    const closed = all.filter((t) => t.status === 'CLOSED');
    expect(closed).toHaveLength(10);
    expect(closed.every((t) => t.csat && t.csat.score >= 1 && t.csat.score <= 5)).toBe(true);
    expect(all.every((t) => t.createdAt <= now && (t.firstRespondedAt ?? now) <= now)).toBe(true);
    expect(all.filter((t) => !t.assigneeId)).toHaveLength(2);
    const pool = await TicketRoutingModel.findById('default').lean();
    expect(pool?.agentIds).toHaveLength(3);
    expect(entries.filter((e) => e.kind === 'TICKET_OPENED')).toHaveLength(45);
    const csat = entries.filter((e) => e.kind === 'TICKET_CSAT_RECEIVED');
    expect(csat).toHaveLength(10);
    expect(new Set(csat.map((e) => `${e.actor}|${e.actorId}`))).toEqual(new Set(['Customer|null']));
    expect(entries.filter((e) => e.kind === 'TICKET_OPENED').every((e) => e.actorId)).toBe(true);
    // Every ticket links its contact's company (contactsPort.companyIdOf), titled live.
    const contacts = await mongoose.connection.collection('contacts').find().toArray();
    const companyOf = new Map(
      contacts.map((c) => [String(c._id), c.companyId ? String(c.companyId) : null]),
    );
    for (const t of all)
      expect(t.companyId ? String(t.companyId) : null).toBe(companyOf.get(String(t.contactId)));
    expect(all.filter((t) => t.companyId).length).toBeGreaterThan(30);
    const opened = entries.filter((e) => e.kind === 'TICKET_OPENED');
    expect(
      opened.every((e) => e.refs.some((r) => r.type === 'CONTACT' && r.title.length > 0)),
    ).toBe(true);
    expect(opened.filter((e) => e.refs.some((r) => r.type === 'COMPANY'))).toHaveLength(
      all.filter((t) => t.companyId).length,
    );
    const answered = all.filter((t) => t.firstRespondedAt).length;
    expect(await TicketMessageModel.countDocuments({ public: true })).toBe(answered);
  });

  it('is idempotent: a second run adds no ticket, message or timeline entry', async () => {
    const { ctx, entries } = recordingContext(new Date(now.getTime() + 86_400_000));
    const before = await TicketMessageModel.countDocuments();
    await seed(ctx);
    expect(await TicketModel.countDocuments()).toBe(45);
    expect(await TicketMessageModel.countDocuments()).toBe(before);
    expect(entries).toEqual([]);
  });
});
