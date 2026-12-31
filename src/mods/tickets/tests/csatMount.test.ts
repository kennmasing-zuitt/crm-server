import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../../../app.js';
import { env } from '../../../core/config/env.js';
import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from '../../../core/http/security.js';
import { RELAXED_LIMITS, useTestApp } from '../../../test/harness.js';
import { closedTicketWithToken } from './helpers.js';

// /csat/:token as app.ts mounts it (DECISIONS 19): global rate limit, CSRF guard on POST, the
// router's own limit; GET answers JSON only when asked, so the survey page itself still loads.
const clientDist = mkdtempSync(join(tmpdir(), 'crm-csat-dist-'));
writeFileSync(join(clientDist, 'index.html'), '<!doctype html><title>CRM</title>');
const { app } = useTestApp({ clientDist });
afterAll(() => rmSync(clientDist, { recursive: true, force: true }));

// Ticket closed a day before the real clock: the token is valid for 14 days from then.
const closed = () => closedTicketWithToken(new Date(Date.now() - 24 * 60 * 60_000));
const post = (token: string, site = 'same-origin') =>
  request(app())
    .post(`/csat/${token}`)
    .set(CLIENT_HEADER, CLIENT_HEADER_VALUE)
    .set('Origin', env.APP_ORIGIN)
    .set('Sec-Fetch-Site', site)
    .set('Content-Type', 'application/json');

/** TICKET_CSAT_RECEIVED entries on the ticket, straight from the collection. */
const entriesOf = (ticketId: string) =>
  mongoose.connection
    .collection('timeline_entries')
    .find({ 'subject.id': new mongoose.Types.ObjectId(ticketId), kind: 'TICKET_CSAT_RECEIVED' })
    .toArray();

let output: string[] = [];
beforeEach(() => {
  output = [];
  const keep = (...parts: unknown[]) => {
    output.push(parts.map(String).join(' '));
    return true;
  };
  for (const method of ['log', 'error', 'warn', 'info', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation(keep);
  }
  vi.spyOn(process.stdout, 'write').mockImplementation(keep as never);
  vi.spyOn(process.stderr, 'write').mockImplementation(keep as never);
});
afterEach(() => vi.restoreAllMocks());

describe('POST /csat/:token through app.ts', () => {
  it('refuses a cross-site POST and stores nothing; same-origin answers once, then "already"', async () => {
    const s = await closed();
    const cross = await post(s.token, 'cross-site').send({ score: 2 });
    expect(cross.status).toBe(403);
    expect(cross.body.errors[0].extensions.code).toBe('FORBIDDEN');
    const form = await request(app())
      .post(`/csat/${s.token}`)
      .set(CLIENT_HEADER, CLIENT_HEADER_VALUE)
      .type('form')
      .send({ score: '2' });
    expect(form.status).toBe(415);
    const first = await post(s.token).send({ score: 4, comment: 'Salamat po' });
    expect([first.status, first.body]).toEqual([200, { ok: true }]);
    const again = await post(s.token).send({ score: 1 });
    expect(again.status).toBe(409);
    expect(again.body.errors[0].extensions.code).toBe('CSAT_ALREADY_SUBMITTED');
    expect(output.join('\n')).not.toContain(s.token);
  });

  it('writes TICKET_CSAT_RECEIVED as the system actor "Customer", no account id', async () => {
    const s = await closed();
    expect((await post(s.token).send({ score: 5 })).body).toEqual({ ok: true });
    const entries = await entriesOf(s.ticket.id);
    expect(entries).toMatchObject([
      {
        kind: 'TICKET_CSAT_RECEIVED',
        actorId: null,
        actorName: 'Customer',
        summary: `CSAT 5 of 5 on ${s.ticket.ref}`,
        meta: { ref: s.ticket.ref, score: 5 },
      },
    ]);
  });

  it('GraphQL submitCsat writes the same entry; a failing timeline write stores no answer', async () => {
    const s = await closed();
    const broken = await createApp({
      limits: RELAXED_LIMITS,
      logError: () => {},
      timelineHooks: [
        async () => {
          throw new Error('hook down');
        },
      ],
    });
    const submit = (target: typeof broken, score: number) =>
      request(target)
        .post('/graphql')
        .set(CLIENT_HEADER, CLIENT_HEADER_VALUE)
        .send({ query: `mutation { submitCsat(token: "${s.token}", score: ${score}) }` });
    const failed = await submit(broken, 1);
    expect(failed.body.errors[0].extensions.code).toBe('INTERNAL_ERROR');
    expect(await entriesOf(s.ticket.id)).toEqual([]);
    const stored = await mongoose.connection
      .collection('tickets')
      .findOne({ _id: new mongoose.Types.ObjectId(s.ticket.id) });
    expect(stored?.csat ?? null).toBeNull();
    expect((await submit(app(), 3)).body).toEqual({ data: { submitCsat: true } });
    expect((await entriesOf(s.ticket.id)).map((e) => [e.kind, e.actorName, e.actorId])).toEqual([
      ['TICKET_CSAT_RECEIVED', 'Customer', null],
    ]);
  });

  it('a POST without the client header is refused before the body is read', async () => {
    const s = await closed();
    const res = await request(app())
      .post(`/csat/${s.token}`)
      .set('Content-Type', 'application/json')
      .send({ score: 5 });
    expect(res.status).toBe(403);
    expect((await post(s.token).send({ score: 5 })).body).toEqual({ ok: true });
  });

  it('a broken body and an unknown token answer in the error shape; the token is never logged', async () => {
    const s = await closed();
    const broken = await post(s.token).send('{"score":');
    expect(broken.status).toBe(400);
    expect(broken.body.errors[0].extensions.code).toBe('VALIDATION_ERROR');
    const unknown = 'Z'.repeat(43);
    const res = await post(unknown).send({ score: 3 });
    expect([res.status, res.body.errors[0].extensions.code]).toEqual([404, 'CSAT_TOKEN_INVALID']);
    expect(output.join('\n')).not.toContain(s.token);
    expect(output.join('\n')).not.toContain(unknown);
  });
});

describe('GET /csat/:token through app.ts', () => {
  it('answers JSON to a JSON request and the client page to a browser', async () => {
    const s = await closed();
    const json = await request(app()).get(`/csat/${s.token}`).accept('json');
    expect(json.status).toBe(200);
    expect(json.headers['cache-control']).toBe('no-store');
    expect(json.body).toMatchObject({ ticketRef: s.ticket.ref, subject: 'Refund status' });
    const page = await request(app()).get(`/csat/${s.token}`).accept('html');
    expect(page.status).toBe(200);
    expect(page.headers['content-type']).toMatch(/text\/html/);
    expect(page.text).toContain('<title>CRM</title>');
  });
});
