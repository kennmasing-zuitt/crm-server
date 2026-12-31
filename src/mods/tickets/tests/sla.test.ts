import { describe, expect, it } from 'vitest';

import { makeTicket } from '../../../test/factories/service.js';
import { useTestDb } from '../../../test/harness.js';
import { manilaInstant } from '../../../shared/time/manila.js';
import { TicketModel } from '../db/ticket.model.js';
import { firstResponseDue, slaFilter, slaStateOf } from '../service/sla.js';

const at = (date: string, time: string) => manilaInstant(date, time);

describe('firstResponseDue: 4 business hours, Manila, minus PH holidays', () => {
  it('Friday 17:00 is due Monday 12:00', () => {
    expect(firstResponseDue(at('2026-12-04', '17:00'))).toEqual(at('2026-12-07', '12:00'));
  });

  it('opened at midnight starts counting at 09:00 the same day', () => {
    expect(firstResponseDue(at('2026-12-01', '00:00'))).toEqual(at('2026-12-01', '13:00'));
  });

  it('opened at 23:59 counts from the next business morning', () => {
    expect(firstResponseDue(at('2026-12-01', '23:59'))).toEqual(at('2026-12-02', '13:00'));
  });

  it('a deadline that lands on 18:00 stays on that day', () => {
    expect(firstResponseDue(at('2026-12-01', '14:00'))).toEqual(at('2026-12-01', '18:00'));
  });

  it('skips Rizal Day, the last day of the year and New Year (Tue 17:00 -> Mon 4 Jan 12:00)', () => {
    expect(firstResponseDue(at('2026-12-29', '17:00'))).toEqual(at('2027-01-04', '12:00'));
  });

  it('skips Christmas Eve and Christmas (Wed 23 Dec 16:00 -> Mon 28 Dec 11:00)', () => {
    expect(firstResponseDue(at('2026-12-23', '16:00'))).toEqual(at('2026-12-28', '11:00'));
  });
});

describe('slaStateOf at read', () => {
  const due = at('2026-12-07', '12:00');
  it('answered on or before the due time is MET; after it BREACHED', () => {
    expect(slaStateOf({ firstResponseDueAt: due, firstRespondedAt: due })).toBe('MET');
    const late = new Date(due.getTime() + 1000);
    expect(slaStateOf({ firstResponseDueAt: due, firstRespondedAt: late })).toBe('BREACHED');
  });

  it('unanswered: ON_TRACK, AT_RISK under 60 business minutes, BREACHED from the due time', () => {
    const ticket = { firstResponseDueAt: due };
    expect(slaStateOf(ticket, at('2026-12-07', '10:59'))).toBe('ON_TRACK');
    expect(slaStateOf(ticket, at('2026-12-07', '11:00'))).toBe('ON_TRACK');
    expect(slaStateOf(ticket, at('2026-12-07', '11:01'))).toBe('AT_RISK');
    expect(slaStateOf(ticket, due)).toBe('BREACHED');
  });

  it('the weekend does not count: Saturday before a Monday 09:30 deadline is AT_RISK', () => {
    const ticket = { firstResponseDueAt: at('2026-12-07', '09:30') };
    expect(slaStateOf(ticket, at('2026-12-05', '15:00'))).toBe('AT_RISK');
    expect(slaStateOf({ firstResponseDueAt: due }, at('2026-12-05', '15:00'))).toBe('ON_TRACK');
  });
});

useTestDb();

describe('slaFilter selects exactly what slaStateOf says', () => {
  it('agrees for every state over a spread of tickets and clocks', async () => {
    const dues = ['09:30', '10:30', '11:30', '12:00', '13:00', '17:59'].map((t) =>
      at('2026-12-07', t),
    );
    for (const due of dues) {
      await makeTicket({ firstResponseDueAt: due });
      await makeTicket({
        firstResponseDueAt: due,
        firstRespondedAt: new Date(due.getTime() - 60_000),
      });
      await makeTicket({
        firstResponseDueAt: due,
        firstRespondedAt: new Date(due.getTime() + 60_000),
      });
    }
    const all = await TicketModel.find().lean();
    const clocks = [
      at('2026-12-05', '15:00'),
      at('2026-12-07', '08:00'),
      at('2026-12-07', '11:15'),
      at('2026-12-07', '12:00'),
      at('2026-12-07', '17:30'),
    ];
    for (const now of clocks) {
      for (const state of ['ON_TRACK', 'AT_RISK', 'BREACHED', 'MET'] as const) {
        const want = all
          .filter((t) => slaStateOf(t, now) === state)
          .map((t) => String(t._id))
          .sort();
        const got = (await TicketModel.find(slaFilter(state, now)).select('_id').lean())
          .map((t) => String(t._id))
          .sort();
        expect(got, `${state} at ${now.toISOString()}`).toEqual(want);
      }
    }
  });
});
