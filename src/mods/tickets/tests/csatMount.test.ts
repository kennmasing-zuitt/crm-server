import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { env } from '../../../core/config/env.js';
import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from '../../../core/http/security.js';
import { useTestApp } from '../../../test/harness.js';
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
