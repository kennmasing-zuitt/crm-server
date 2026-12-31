import mongoose from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';

import { demoEmail, demoTotpSecret } from '../../../seed/demo.js';
import { newClient, totpNow, useTestApp, wrongCode } from '../../../test/harness.js';
import { usersModule } from '../../users/index.js';
import { AUTH_STATE, ME, SIGN_IN, type StageData, VERIFY_TOTP } from './docs.js';
import { fakeSeedContext } from '../../../test/contexts.js';

// The seeded demo accounts, signed in through GraphQL exactly as the client does: email and
// SEED_DEMO_PASSWORD, then the code an authenticator app shows for the derived secret.
const { app } = useTestApp();
const DEMO_PASSWORD = 'demo password para sa pagsubok';
const secretOf = (email: string) => demoTotpSecret(DEMO_PASSWORD, email);
const users = () => mongoose.connection.collection('users');

beforeAll(async () => {
  const lines: string[] = [];
  await usersModule.seed!(
    fakeSeedContext({ demoPassword: DEMO_PASSWORD, secret: (l) => lines.push(l) }).ctx,
  );
  expect(lines).toHaveLength(8);
});

async function toChallenge(email: string) {
  const client = newClient(app());
  const res = await client.gql<{ signIn: StageData }>(SIGN_IN, { email, password: DEMO_PASSWORD });
  expect(res.data?.signIn).toEqual({ stage: 'TOTP_CHALLENGE', me: null });
  return client;
}

describe('sign-in with a seeded demo account', () => {
  const email = demoEmail('SUPER_ADMIN');
  let usedCode = '';

  it('password + the current TOTP code reach FULL as that role', async () => {
    const client = await toChallenge(email);
    usedCode = await totpNow(secretOf(email));
    const res = await client.gql<{ verifyTotp: StageData }>(VERIFY_TOTP, { code: usedCode });
    expect(res.code).toBeNull();
    expect(res.data?.verifyTotp.stage).toBe('FULL');
    expect(res.data?.verifyTotp.me).toMatchObject({ email, roleKey: 'SUPER_ADMIN' });
    expect(res.data?.verifyTotp.me?.permissions).toContain('users:manage-super-admins');
    const me = await client.gql<{ me: { email: string; roleLabel: string } }>(ME);
    expect(me.data?.me).toMatchObject({ email, roleLabel: 'Super Admin' });
  });

  it('the same code a second time is refused (replay), and that refusal counts as a wrong code', async () => {
    const client = await toChallenge(email);
    const before = (await users().findOne({ email }))?.totp.failedCount ?? 0;
    const res = await client.gql(VERIFY_TOTP, { code: usedCode });
    expect(res.code).toBe('INVALID_TOTP_CODE');
    expect((await users().findOne({ email }))?.totp.failedCount).toBe(before + 1);
    const state = await client.gql<{ authState: StageData }>(AUTH_STATE);
    expect(state.data?.authState).toEqual({ stage: 'TOTP_CHALLENGE', me: null });
  });
});

describe('wrong codes count toward the 15-minute lockout', () => {
  it('each wrong code adds one; the fifth locks, and then even the right code is TOTP_LOCKED', async () => {
    const email = demoEmail('SALES_REP');
    const secret = secretOf(email);
    const client = await toChallenge(email);
    const wrong = await wrongCode(secret);
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      expect((await client.gql(VERIFY_TOTP, { code: wrong })).code).toBe('INVALID_TOTP_CODE');
      expect((await users().findOne({ email }))?.totp.failedCount).toBe(attempt);
    }
    expect((await client.gql(VERIFY_TOTP, { code: wrong })).code).toBe('INVALID_TOTP_CODE');
    const locked = (await users().findOne({ email }))?.totp;
    expect(locked?.lockedUntil.getTime() - Date.now()).toBeGreaterThan(14 * 60 * 1000);
    const right = await client.gql(VERIFY_TOTP, { code: await totpNow(secret) });
    expect(right.code).toBe('TOTP_LOCKED');
    expect(right.errors[0]?.extensions.retryAfterSeconds).toBeGreaterThan(14 * 60);
    expect((await client.gql(ME)).code).toBe('UNAUTHENTICATED');
  });
});

describe('a role without the admin permission is refused by the server', () => {
  const ADMIN_QUERY = '{ accounts { total items { email } } }';
  const ADMIN_MUTATION = `mutation {
    createAccount(input: { email: "x@crm.local", name: { given: "X", family: "Y" }, roleKey: SUPER_ADMIN }) {
      account { id }
    }
  }`;

  it('a signed-in Viewer calling admin fields directly gets FORBIDDEN and no data', async () => {
    const email = demoEmail('VIEWER');
    const client = await toChallenge(email);
    const signed = await client.gql<{ verifyTotp: StageData }>(VERIFY_TOTP, {
      code: await totpNow(secretOf(email)),
    });
    expect(signed.data?.verifyTotp.stage).toBe('FULL');
    expect(signed.data?.verifyTotp.me?.permissions).toEqual([]);
    for (const doc of [ADMIN_QUERY, ADMIN_MUTATION, '{ auditEvents { total } }']) {
      const res = await client.gql(doc);
      expect(res.code, doc).toBe('FORBIDDEN');
      expect(res.data).toBeNull();
    }
    expect(await users().countDocuments({ email: 'x@crm.local' })).toBe(0);
  });

  it('the same admin query works for a seeded Regular Admin', async () => {
    const email = demoEmail('REGULAR_ADMIN');
    const client = await toChallenge(email);
    await client.gql(VERIFY_TOTP, { code: await totpNow(secretOf(email)) });
    const res = await client.gql<{ accounts: { total: number } }>(ADMIN_QUERY);
    expect(res.code).toBeNull();
    expect(res.data?.accounts.total).toBe(8);
  });
});
