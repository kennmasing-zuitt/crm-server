import { describe, expect, it } from 'vitest';

import type { TimelineEntryInput } from '../../../core/ports.js';
import { fakeSeedContext } from '../../../test/contexts.js';
import { useTestDb } from '../../../test/harness.js';
import { manilaInstant } from '../../../shared/time/manila.js';
import { TicketModel } from '../db/ticket.model.js';
import { TicketMessageModel } from '../db/ticketMessage.model.js';
import { TicketRoutingModel } from '../db/ticketRouting.model.js';
import { seed } from '../seed.js';
import { slaFilter, slaStateOf } from '../service/sla.js';

useTestDb();

function seedContext(now: Date) {
  const entries: Array<TimelineEntryInput & { actor: string }> = [];
  const { ctx } = fakeSeedContext({
    now,
    timelineAs: (actor) => ({
      add: async (entry) => {
        entries.push({ ...entry, actor: actor.name });
        return entry as never;
      },
      addMany: async () => 0,
    }),
  });
  return { ctx, entries };
}

describe('tickets seed', () => {
  // A Thursday-evening holiday on purpose: the seed must not depend on a business day.
  const now = manilaInstant('2026-12-31', '19:45');

  it('writes 45 tickets: 5 breaching, 10 closed with CSAT, the rest on time; and the 3-agent pool', async () => {
    const { ctx, entries } = seedContext(now);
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
    expect(entries.filter((e) => e.kind === 'TICKET_CSAT_RECEIVED')).toHaveLength(10);
    const answered = all.filter((t) => t.firstRespondedAt).length;
    expect(await TicketMessageModel.countDocuments({ public: true })).toBe(answered);
  });

  it('is idempotent: a second run adds no ticket, message or timeline entry', async () => {
    const { ctx, entries } = seedContext(new Date(now.getTime() + 86_400_000));
    const before = await TicketMessageModel.countDocuments();
    await seed(ctx);
    expect(await TicketModel.countDocuments()).toBe(45);
    expect(await TicketMessageModel.countDocuments()).toBe(before);
    expect(entries).toEqual([]);
  });
});
