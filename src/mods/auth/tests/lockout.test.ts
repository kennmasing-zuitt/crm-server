import mongoose from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeSession, makeUser, TEST_PASSWORD } from '../../../test/factories/users.js';
import {
  awayFromStepEdge,
  newClient,
  totpNow,
  useTestApp,
  wrongCode,
} from '../../../test/harness.js';
import { SIGN_IN, type StageData, VERIFY_TOTP } from './docs.js';

const { app } = useTestApp();
afterEach(() => {
  vi.useRealTimers();
});

describe('password lockout', () => {
  it('unknown email and wrong password give the same code and the same sentence', async () => {
    const user = await makeUser();
    const client = newClient(app());
    const unknown = await client.gql(SIGN_IN, {
      email: 'walang.tao@crm.local',
      password: TEST_PASSWORD,
    });
    const wrong = await client.gql(SIGN_IN, {
      email: user.email,
      password: 'hindi ito ang password',
    });
    expect(unknown.code).toBe('INVALID_CREDENTIALS');
    expect(wrong.code).toBe('INVALID_CREDENTIALS');
    expect(unknown.errors[0]?.message).toBe(wrong.errors[0]?.message);
    expect(client.cookie).toBeNull();
  });

  it('five wrong passwords lock the account: the sixth attempt is ACCOUNT_LOCKED for 15 minutes', async () => {
    const user = await makeUser();
    const client = newClient(app());
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const res = await client.gql(SIGN_IN, {
        email: user.email,
        password: `maling password ${attempt}`,
      });
      expect(res.code).toBe('INVALID_CREDENTIALS');
    }
    // Even the right password is refused while locked.
    const sixth = await client.gql(SIGN_IN, { email: user.email, password: TEST_PASSWORD });
    expect(sixth.code).toBe('ACCOUNT_LOCKED');
    const wait = sixth.errors[0]?.extensions.retryAfterSeconds as number;
    expect(wait).toBeGreaterThan(14 * 60);
    expect(wait).toBeLessThanOrEqual(15 * 60);

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 15 * 60 * 1000 + 1000 });
    const after = await client.gql<{ signIn: StageData }>(SIGN_IN, {
      email: user.email,
      password: TEST_PASSWORD,
    });
    expect(after.data?.signIn.stage).toBe('TOTP_CHALLENGE');
  });

  it('a correct password resets the count of wrong ones', async () => {
    const user = await makeUser();
    const client = newClient(app());
    for (let round = 0; round < 2; round += 1) {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        await client.gql(SIGN_IN, { email: user.email, password: 'maling password ulit' });
      }
      const ok = await client.gql<{ signIn: StageData }>(SIGN_IN, {
        email: user.email,
        password: TEST_PASSWORD,
      });
      expect(ok.data?.signIn.stage).toBe('TOTP_CHALLENGE');
    }
  });

  it('a disabled account and an expired temporary password are told only to the right password', async () => {
    const disabled = await makeUser({ fields: { status: 'DISABLED' } });
    const expired = await makeUser({
      fields: { mustChangePassword: true, tempPasswordExpiresAt: new Date(Date.now() - 1000) },
    });
    const client = newClient(app());
    const wrong = { password: 'hindi ito ang password' };
    expect((await client.gql(SIGN_IN, { email: disabled.email, ...wrong })).code).toBe(
      'INVALID_CREDENTIALS',
    );
    expect((await client.gql(SIGN_IN, { email: expired.email, ...wrong })).code).toBe(
      'INVALID_CREDENTIALS',
    );
    const right = { password: TEST_PASSWORD };
    expect((await client.gql(SIGN_IN, { email: disabled.email, ...right })).code).toBe(
      'ACCOUNT_DISABLED',
    );
    expect((await client.gql(SIGN_IN, { email: expired.email, ...right })).code).toBe(
      'TEMP_PASSWORD_EXPIRED',
    );
    expect(client.cookie).toBeNull();
  });
});

describe('authenticator code lockout and window', () => {
  async function atChallenge() {
    const user = await makeUser();
    const client = newClient(app());
    client.cookie = (await makeSession(user.id, { stage: 'TOTP_CHALLENGE' })).token;
    return { user, client, secret: user.totpSecret! };
  }

  it('five wrong codes lock code entry: the sixth attempt is TOTP_LOCKED, even with the right code', async () => {
    const { client, secret } = await atChallenge();
    const wrong = await wrongCode(secret);
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      expect((await client.gql(VERIFY_TOTP, { code: wrong })).code).toBe('INVALID_TOTP_CODE');
    }
    const sixth = await client.gql(VERIFY_TOTP, { code: await totpNow(secret) });
    expect(sixth.code).toBe('TOTP_LOCKED');
    expect(sixth.errors[0]?.extensions.retryAfterSeconds).toBeGreaterThan(14 * 60);
  });

  it('accepts one step either side of now and nothing further', async () => {
    for (const [offset, expected] of [
      [-2, 'INVALID_TOTP_CODE'],
      [2, 'INVALID_TOTP_CODE'],
      [-1, null],
      [1, null],
    ] as const) {
      const { client, secret } = await atChallenge();
      await awayFromStepEdge();
      const res = await client.gql(VERIFY_TOTP, { code: await totpNow(secret, offset) });
      expect(res.code, `offset ${offset}`).toBe(expected);
    }
  });

  it('accepts a code typed with a space, refuses malformed input', async () => {
    const { client, secret } = await atChallenge();
    expect((await client.gql(VERIFY_TOTP, { code: 'abcdef' })).code).toBe('INVALID_TOTP_CODE');
    expect((await client.gql(VERIFY_TOTP, { code: '' })).code).toBe('VALIDATION_ERROR');
    const code = await totpNow(secret);
    const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;
    const res = await client.gql<{ verifyTotp: StageData }>(VERIFY_TOTP, { code: spaced });
    expect(res.data?.verifyTotp.stage).toBe('FULL');
  });

  it('of two concurrent requests with the same code, exactly one is accepted', async () => {
    const user = await makeUser();
    const code = await totpNow(user.totpSecret!);
    const clients = await Promise.all(
      [1, 2, 3, 4].map(async () => {
        const client = newClient(app());
        client.cookie = (await makeSession(user.id, { stage: 'TOTP_CHALLENGE' })).token;
        return client;
      }),
    );
    const results = await Promise.all(clients.map((c) => c.gql(VERIFY_TOTP, { code })));
    expect(results.filter((r) => r.code === null)).toHaveLength(1);
    expect(results.filter((r) => r.code === 'INVALID_TOTP_CODE')).toHaveLength(3);
    const stored = await mongoose.connection.collection('users').findOne({ email: user.email });
    expect(stored?.totp.lastStep).toBeGreaterThan(0);
  });
});
