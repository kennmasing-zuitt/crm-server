import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { useTestDb } from '../../../test/harness.js';
import { DAY_MS, manilaInstant } from '../../../shared/time/manila.js';
import { TicketModel } from '../db/ticket.model.js';
import type { TimelineEntryInput, TimelineWriter } from '../../../core/module.js';
import { csatRoutes } from '../http/csatRouter.js';
import type { TicketDeps } from '../service/deps.js';
import { csatRequest, submitCsat } from '../service/csat.js';
import { csatHash } from '../service/csatOffer.js';
import { openTicket } from '../service/open.js';
import { closeTicket } from '../service/status.js';
import { closedTicketWithToken, fakeDeps, fakeRecords, writeCaller } from './helpers.js';

useTestDb();

const CLOSED_AT = manilaInstant('2026-12-10', '15:00');

const closedWithToken = () => closedTicketWithToken(CLOSED_AT);

describe('closeTicket -> CSAT request', () => {
  it('writes one HELD-bound outbox message with /csat/<token>; only the SHA-256 is stored, 14 days', async () => {
    const s = await closedWithToken();
    expect(s.token).toHaveLength(43);
    expect(s.message).toMatchObject({
      toContactId: s.contactId,
      source: { kind: 'CSAT', id: s.ticket.id },
    });
    expect(s.message.bodyText).toContain(`https://crm.test/csat/${s.token}`);
    const raw = await mongoose.connection
      .collection('tickets')
      .findOne({ _id: new mongoose.Types.ObjectId(s.ticket.id) });
    expect(raw?.csatTokenHash).toBe(csatHash(s.token));
    expect(raw?.csatExpiresAt).toEqual(new Date(CLOSED_AT.getTime() + 14 * DAY_MS));
    expect(Object.values(raw ?? {}).map(String)).not.toContain(s.token);
    expect(s.captured.entries.at(-1)?.kind).toBe('TICKET_CLOSED');
    expect(s.captured.entries.at(-1)?.meta).toEqual({ ref: s.ticket.ref });
    expect(s.captured.entries.at(-1)?.summary).toBe(`${s.ticket.ref} closed`);
  });

  it('a contact without an email gets no token and no message', async () => {
    const records = fakeRecords();
    const w = writeCaller(['tickets:read', 'tickets:write'], records);
    const deps = fakeDeps(CLOSED_AT, w.captured, {
      contacts: { emailsFor: async () => [], companyIdOf: async () => null },
    });
    const t = await openTicket(
      w.ctx,
      {
        subject: 'Walk-in',
        description: 'Counter visit.',
        contactId: records.add('Mang Tomas'),
        priority: 'LOW',
      },
      deps,
    );
    await closeTicket(w.ctx, { id: t.id, expectedVersion: 1 }, deps);
    expect(w.captured.mail).toEqual([]);
    expect(await TicketModel.countDocuments({ _id: t.id, csatTokenHash: { $exists: true } })).toBe(
      0,
    );
  });
});

describe('csatRequest / submitCsat', () => {
  it('shows the ticket, takes one answer, then answers CSAT_ALREADY_SUBMITTED', async () => {
    const s = await closedWithToken();
    expect(await csatRequest(s.token, s.deps)).toEqual({
      ticketRef: s.ticket.ref,
      subject: 'Refund status',
      expiresAt: new Date(CLOSED_AT.getTime() + 14 * DAY_MS),
    });
    expect(
      await submitCsat({ token: s.token, score: 4, comment: 'Mabilis' }, s.writer, s.deps),
    ).toBe(true);
    const stored = await TicketModel.findById(s.ticket.id).lean();
    expect(stored?.csat).toMatchObject({ score: 4, comment: 'Mabilis', at: CLOSED_AT });
    await expect(submitCsat({ token: s.token, score: 1 }, s.writer, s.deps)).rejects.toMatchObject({
      code: 'CSAT_ALREADY_SUBMITTED',
    });
    await expect(csatRequest(s.token, s.deps)).rejects.toMatchObject({
      code: 'CSAT_ALREADY_SUBMITTED',
    });
  });

  it('two answers at once store exactly one', async () => {
    const s = await closedWithToken();
    const results = await Promise.allSettled(
      [3, 5].map((score) => submitCsat({ token: s.token, score }, s.writer, s.deps)),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(lost.reason).toMatchObject({ code: 'CSAT_ALREADY_SUBMITTED' });
  });

  it('unknown, malformed and expired tokens are CSAT_TOKEN_INVALID', async () => {
    const s = await closedWithToken();
    await expect(csatRequest('A'.repeat(43), s.deps)).rejects.toMatchObject({
      code: 'CSAT_TOKEN_INVALID',
    });
    await expect(csatRequest('short', s.deps)).rejects.toMatchObject({
      code: 'CSAT_TOKEN_INVALID',
    });
    s.deps.clock.now = new Date(CLOSED_AT.getTime() + 14 * DAY_MS);
    await expect(csatRequest(s.token, s.deps)).rejects.toMatchObject({
      code: 'CSAT_TOKEN_INVALID',
    });
    await expect(submitCsat({ token: s.token, score: 5 }, s.writer, s.deps)).rejects.toMatchObject({
      code: 'CSAT_TOKEN_INVALID',
    });
  });

  it('writes TICKET_CSAT_RECEIVED through the given writer inside the answer transaction', async () => {
    const s = await closedWithToken();
    const written: Array<{ entry: TimelineEntryInput; inTransaction: boolean }> = [];
    const writer: TimelineWriter = {
      add: async (entry, options) => {
        written.push({ entry, inTransaction: options.session.inTransaction() });
        return entry as never;
      },
      addMany: async () => 0,
    };
    await submitCsat({ token: s.token, score: 5 }, writer, s.deps);
    expect(written).toHaveLength(1);
    expect(written[0]!.inTransaction).toBe(true);
    expect(written[0]!.entry).toMatchObject({
      kind: 'TICKET_CSAT_RECEIVED',
      subject: { type: 'TICKET', id: s.ticket.id },
      refs: [{ type: 'CONTACT', id: s.contactId, title: 'Ligaya Ramos' }],
      summary: `CSAT 5 of 5 on ${s.ticket.ref}`,
      meta: { ref: s.ticket.ref, score: 5 },
    });
  });

  it('a failing timeline write rolls the answer back', async () => {
    const s = await closedWithToken();
    const failing: TimelineWriter = {
      add: async () => Promise.reject(new Error('timeline down')),
      addMany: async () => 0,
    };
    await expect(submitCsat({ token: s.token, score: 2 }, failing, s.deps)).rejects.toThrow(
      'timeline down',
    );
    expect((await TicketModel.findById(s.ticket.id).lean())?.csat ?? null).toBeNull();
    expect(await submitCsat({ token: s.token, score: 3 }, s.writer, s.deps)).toBe(true);
  });
});

describe('REST /csat/:token (no session)', () => {
  const appWith = (s: { writer: TimelineWriter; deps: TicketDeps }, points = 50) =>
    express().use(csatRoutes(s.writer, s.deps, { points, duration: 60 }));

  it('GET shows, POST answers once, then 409; bad input is 400; unknown 404', async () => {
    const s = await closedWithToken();
    const app = appWith(s);
    const shown = await request(app).get(`/csat/${s.token}`).accept('json');
    expect(shown.status).toBe(200);
    expect(shown.body).toMatchObject({ ticketRef: s.ticket.ref, subject: 'Refund status' });
    expect(
      (await request(app).post(`/csat/${s.token}`).send({ score: 9 })).body.errors[0].extensions
        .fields[0].path,
    ).toBe('score');
    expect(
      (await request(app).post(`/csat/${s.token}`).send({ score: 5, comment: 'Salamat' })).body,
    ).toEqual({ ok: true });
    const again = await request(app).post(`/csat/${s.token}`).send({ score: 5 });
    expect([again.status, again.body.errors[0].extensions.code]).toEqual([
      409,
      'CSAT_ALREADY_SUBMITTED',
    ]);
    expect(
      (
        await request(app)
          .get(`/csat/${'B'.repeat(43)}`)
          .accept('json')
      ).status,
    ).toBe(404);
    const broken = await request(app)
      .post(`/csat/${s.token}`)
      .set('Content-Type', 'application/json')
      .send('{"score":');
    expect(broken.status).toBe(400);
  });

  it('is rate limited per IP (429 with Retry-After)', async () => {
    const s = await closedWithToken();
    const app = appWith(s, 2);
    await request(app).get(`/csat/${s.token}`).accept('json');
    await request(app).get(`/csat/${s.token}`).accept('json');
    const third = await request(app).get(`/csat/${s.token}`).accept('json');
    expect(third.status).toBe(429);
    expect(third.headers['retry-after']).toBeDefined();
  });
});
