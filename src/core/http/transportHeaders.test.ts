import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { securityHeaders } from './headers.js';

async function headersFor(https: boolean) {
  const app = express().use(securityHeaders(https));
  app.get('/', (_req, res) => {
    res.send('ok');
  });
  return (await request(app).get('/')).headers;
}

describe('security headers by transport', () => {
  it('HTTPS keeps upgrade-insecure-requests and HSTS', async () => {
    const headers = await headersFor(true);
    expect(headers['content-security-policy']).toContain('upgrade-insecure-requests');
    expect(headers['strict-transport-security']).toBeDefined();
  });

  it('plain HTTP drops both and keeps the rest of the policy', async () => {
    const headers = await headersFor(false);
    expect(headers['content-security-policy']).not.toContain('upgrade-insecure-requests');
    expect(headers['content-security-policy']).toContain("script-src 'self'");
    expect(headers['strict-transport-security']).toBeUndefined();
  });
});
