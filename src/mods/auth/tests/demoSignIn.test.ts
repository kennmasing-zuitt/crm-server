import mongoose from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';

import { DEMO_ACCOUNTS, demoEmail, demoTotpSecret } from '../../../shared/seed/demo.js';
import { seedId } from '../../../shared/seed/seedId.js';
import { fakeSeedContext } from '../../../test/contexts.js';
import { newClient, totpNow, useTestApp, wrongCode } from '../../../test/harness.js';
import { usersModule } from '../../users/index.js';
import { AUTH_STATE, ME, SIGN_IN, type StageData, VERIFY_TOTP } from './docs.js';

// The seeded demo accounts (plan C section 7), signed in through GraphQL exactly as the client
// does: email and SEED_DEMO_PASSWORD, then the code an authenticator shows for the secret
// base32(HMAC-SHA256(SEED_TOTP_ROOT, email))[0..32]. Each account signs in once per 30 s step.
const { app } = useTestApp();
const seeded = fakeSeedContext();
const { demoPassword, totpRoot } = seeded.ctx;
const secretOf = (email: string) => demoTotpSecret(totpRoot, email);
const users = () => mongoose.connection.collection('users');
const email = (local: string) => `${local}@crm.local`;

beforeAll(async () => {
  await usersModule.seed!(seeded.ctx);
});

async function toChallenge(address: string) {
  const client = newClient(app());
  const res = await client.gql<{ signIn: StageData }>(SIGN_IN, {
    email: address,
    password: demoPassword,
  });
  expect(res.data?.signIn, address).toEqual({ stage: 'TOTP_CHALLENGE', me: null });
  return client;
}

describe('the demo seed', () => {
  it('creates the twelve plan C accounts, pre-enrolled, with sales teams', async () => {
    const rows = await users()
      .find({}, { projection: { email: 1, roleKey: 1, team: 1, 'totp.enabledAt': 1 } })
      .toArray();
    expect(rows.map((r) => r.email).sort()).toEqual(DEMO_ACCOUNTS.map(demoEmail).sort());
    const teams = Object.fromEntries(rows.map((r) => [r.email, r.team ?? null]));
    expect(teams).toMatchObject({
      'manager@crm.local': 'NCR',
      'rep@crm.local': 'NCR',
      'rep2@crm.local': 'NCR',
      'rep3@crm.local': 'Cebu',
      'agent@crm.local': null,
    });
    for (const row of rows) expect(row.totp?.enabledAt, row.email).toBeInstanceOf(Date);
    expect(String(rows.find((r) => r.email === 'rep@crm.local')?._id)).toBe(
      String(seedId('users:rep@crm.local')),
    );
  });

  it('writes one otpauth URI per new account to the secrets sink, and is idempotent', async () => {
    expect(seeded.secrets).toHaveLength(12);
    expect(seeded.secrets[0]).toMatch(/^super@crm\.local {2}otpauth:\/\/totp\/CRM:super%40crm/);
    expect(seeded.lines.join('\n')).not.toMatch(/otpauth|secret=/);
    const again = fakeSeedContext({ demoPassword, totpRoot });
    await usersModule.seed!(again.ctx);
    expect(again.secrets).toEqual([]);
    expect(again.lines.filter((l) => l.includes('(exists, unchanged)'))).toHaveLength(12);
    expect(await users().countDocuments()).toBe(12);
  });
});

describe('sign-in with a seeded demo account', () => {
  const address = email('super');
  let usedCode = '';

  it('password + the current derived TOTP code reach FULL as that role', async () => {
    const client = await toChallenge(address);
    usedCode = await totpNow(secretOf(address));
    const res = await client.gql<{ verifyTotp: StageData }>(VERIFY_TOTP, { code: usedCode });
    expect(res.code).toBeNull();
    expect(res.data?.verifyTotp.stage).toBe('FULL');
    expect(res.data?.verifyTotp.me).toMatchObject({ email: address, roleKey: 'SUPER_ADMIN' });
    expect(res.data?.verifyTotp.me?.permissions).toContain('users:manage-admins');
    const me = await client.gql<{ me: { email: string; roleLabel: string } }>(ME);
    expect(me.data?.me).toMatchObject({ email: address, roleLabel: 'Super Admin' });
  });

  it('the same code a second time is refused (replay) and counts as a wrong code', async () => {
    const client = await toChallenge(address);
    const before = (await users().findOne({ email: address }))?.totp.failedCount ?? 0;
    const res = await client.gql(VERIFY_TOTP, { code: usedCode });
    expect(res.code).toBe('INVALID_TOTP_CODE');
    expect((await users().findOne({ email: address }))?.totp.failedCount).toBe(before + 1);
    const state = await client.gql<{ authState: StageData }>(AUTH_STATE);
    expect(state.data?.authState).toEqual({ stage: 'TOTP_CHALLENGE', me: null });
  });

  it('every other demo account reaches FULL with its own role', async () => {
    for (const account of DEMO_ACCOUNTS.filter((a) => a.local !== 'super' && a.local !== 'rep3')) {
      const address2 = demoEmail(account);
      const client = await toChallenge(address2);
      const res = await client.gql<{ verifyTotp: StageData }>(VERIFY_TOTP, {
        code: await totpNow(secretOf(address2)),
      });
      expect(res.data?.verifyTotp.me?.roleKey, address2).toBe(account.roleKey);
    }
  });
});

describe('wrong codes count toward the lockout (5 tries, 15 minutes by default)', () => {
  it('each wrong code adds one; the fifth locks, then even the right code is TOTP_LOCKED', async () => {
    const address = email('rep3');
    const secret = secretOf(address);
    const client = await toChallenge(address);
    const wrong = await wrongCode(secret);
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      expect((await client.gql(VERIFY_TOTP, { code: wrong })).code).toBe('INVALID_TOTP_CODE');
      expect((await users().findOne({ email: address }))?.totp.failedCount).toBe(attempt);
    }
    expect((await client.gql(VERIFY_TOTP, { code: wrong })).code).toBe('INVALID_TOTP_CODE');
    const locked = (await users().findOne({ email: address }))?.totp;
    expect(locked?.lockedUntil.getTime() - Date.now()).toBeGreaterThan(14 * 60 * 1000);
    const right = await client.gql(VERIFY_TOTP, { code: await totpNow(secret) });
    expect(right.code).toBe('TOTP_LOCKED');
    expect(right.errors[0]?.extensions.retryAfterSeconds).toBeGreaterThan(14 * 60);
    expect((await client.gql(ME)).code).toBe('UNAUTHENTICATED');
  });
});
