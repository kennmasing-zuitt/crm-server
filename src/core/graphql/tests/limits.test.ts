import { describe, expect, it } from 'vitest';

import { createApp } from '../../../app.js';
import { RELAXED_LIMITS, newClient, useTestDb } from '../../../test/harness.js';
import { signedInAs } from '../../../test/session.js';

// Graft 6: limits count resolver calls, so aliases cannot multiply one request's budget; an
// operation may select at most 10 root fields and 30 aliases; introspection is off outside dev.
useTestDb();

const aliased = (n: number, field = 'health') =>
  `{ ${Array.from({ length: n }, (_, i) => `a${i}: ${field}`).join(' ')} }`;

describe('operation shape limits', () => {
  it('10 root fields pass, 11 are refused', async () => {
    const app = await createApp({ limits: RELAXED_LIMITS, logError: () => {} });
    const client = newClient(app);
    expect((await client.gql(aliased(10))).code).toBeNull();
    const over = await client.gql(aliased(11));
    expect(over.code).toBe('GRAPHQL_VALIDATION_FAILED');
    expect(over.errors[0]?.message).toBe('The operation selects 11 root fields; the limit is 10.');
  });

  it('31 aliases anywhere in the operation are refused, fragments included', async () => {
    const app = await createApp({ limits: RELAXED_LIMITS, logError: () => {} });
    const client = newClient(app);
    const nested = Array.from({ length: 31 }, (_, i) => `s${i}: stage`).join(' ');
    const res = await client.gql(
      `query { authState { ...F } } fragment F on AuthState { ${nested} }`,
    );
    expect(res.code).toBe('GRAPHQL_VALIDATION_FAILED');
    expect(res.errors.map((e) => e.message)).toContain(
      'The operation uses 31 aliases; the limit is 30.',
    );
    const fine = Array.from({ length: 30 }, (_, i) => `s${i}: stage`).join(' ');
    expect((await client.gql(`{ authState { ${fine} } }`)).code).toBeNull();
  });

  it('introspection is off outside development', async () => {
    const app = await createApp({ limits: RELAXED_LIMITS, logError: () => {} });
    const res = await newClient(app).gql('{ __schema { types { name } } }');
    expect(res.code).toBe('GRAPHQL_VALIDATION_FAILED');
    expect(res.data).toBeNull();
  });
});

describe('rate limits count every resolver call (aliases included)', () => {
  it('perCall: 5 points; one request with 5 aliases spends them, the next call is refused', async () => {
    const app = await createApp({
      limits: { ...RELAXED_LIMITS, perCall: { points: 5, duration: 60 } },
      logError: () => {},
    });
    const { client } = await signedInAs(app, 'SALES_REP');
    const five = await client.gql(aliased(5, 'me { id }'));
    expect(five.code).toBeNull();
    const next = await client.gql('{ me { id } }');
    expect(next.code).toBe('RATE_LIMITED');
    expect(next.errors[0]?.extensions.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('SEARCH bucket: aliases of search spend one point each', async () => {
    const app = await createApp({
      limits: { ...RELAXED_LIMITS, searchPerSession: { points: 3, duration: 60 } },
      logError: () => {},
    });
    const { client } = await signedInAs(app, 'SALES_REP');
    const res = await client.gql(aliased(4, 'search(q: "santos") { id }'));
    const codes = res.errors.map((e) => e.extensions.code);
    expect(codes).toEqual(['RATE_LIMITED']);
    expect(Object.values(res.data ?? {}).filter((v) => v !== null)).toHaveLength(0);
  });
});
