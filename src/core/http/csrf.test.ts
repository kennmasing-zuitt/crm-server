import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { useTestApp } from '../../test/harness.js';

// Graft 5: CSRF on /graphql beyond SameSite=Strict. Each refusal happens before GraphQL runs.
const { app } = useTestApp();
const HEALTH = JSON.stringify({ query: '{ health }' });
const base = () =>
  request(app())
    .post('/graphql')
    .set('x-crm-client', 'web')
    .set('Content-Type', 'application/json');

describe('CSRF guard', () => {
  it('accepts a same-origin JSON POST with the client header', async () => {
    const res = await base()
      .set('Origin', 'https://crm.test')
      .set('Sec-Fetch-Site', 'same-origin')
      .send(HEALTH);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { health: 'ok' } });
  });

  it.each([
    ['text/plain (a no-preflight cross-site form)', 'text/plain'],
    ['a form encoding', 'application/x-www-form-urlencoded'],
    ['multipart', 'multipart/form-data; boundary=x'],
  ])('refuses Content-Type %s with 415', async (_name, type) => {
    const res = await request(app())
      .post('/graphql')
      .set('x-crm-client', 'web')
      .set('Content-Type', type)
      .send(HEALTH);
    expect(res.status).toBe(415);
    expect(res.body.errors[0].extensions.code).toBe('FORBIDDEN');
  });

  it.each(['cross-site', 'same-site', 'none'])('refuses Sec-Fetch-Site: %s', async (site) => {
    const res = await base().set('Sec-Fetch-Site', site).send(HEALTH);
    expect(res.status).toBe(403);
    expect(res.body.errors[0].message).toBe('Cross-site requests are not allowed.');
  });

  it('refuses a missing or wrong client header, and a foreign Origin', async () => {
    const noHeader = await request(app())
      .post('/graphql')
      .set('Content-Type', 'application/json')
      .send(HEALTH);
    expect(noHeader.status).toBe(403);
    const wrong = await base().set('x-crm-client', 'curl').send(HEALTH);
    expect(wrong.status).toBe(403);
    const foreign = await base().set('Origin', 'https://crm.test.evil.example').send(HEALTH);
    expect(foreign.status).toBe(403);
    expect(foreign.body.errors[0].message).toBe('Request origin is not allowed.');
  });

  it('refuses GET and other methods with 405 and Allow: POST', async () => {
    for (const method of ['get', 'put', 'delete'] as const) {
      const res = await request(app())[method]('/graphql').set('x-crm-client', 'web');
      expect(res.status, method).toBe(405);
      expect(res.headers.allow).toBe('POST');
    }
  });
});
