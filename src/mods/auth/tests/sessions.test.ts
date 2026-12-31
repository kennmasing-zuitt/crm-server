import mongoose, { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import { makeSession, makeUser, TEST_PASSWORD } from '../../../test/factories/users.js';
import { newClient, totpNow, useTestApp } from '../../../test/harness.js';
import { signedInAs } from '../../../test/session.js';
import { usersPort } from '../../users/index.js';
import {
  AUTH_STATE,
  CHANGE_PASSWORD,
  ME,
  SIGN_IN,
  SIGN_OUT,
  SIGN_OUT_EVERYWHERE,
  type StageData,
  VERIFY_TOTP,
} from './docs.js';

const { app } = useTestApp();
const MIN = 60 * 1000;
const sessions = () => mongoose.connection.collection('sessions');

async function clientWith(userId: string, options: Parameters<typeof makeSession>[1] = {}) {
  const session = await makeSession(userId, options);
  const client = newClient(app());
  client.cookie = session.token;
  return { client, sessionId: session.id };
}

describe('session cookie', () => {
  it('is HttpOnly, Secure, SameSite=Strict, Path=/, host-only and a browser-session cookie', async () => {
    const user = await makeUser();
    const client = newClient(app());
    const res = await client.gql(SIGN_IN, { email: user.email, password: TEST_PASSWORD });
    expect(res.setCookie).toHaveLength(1);
    const [pair, ...attributes] = res.setCookie[0]!.split('; ');
    expect(pair).toMatch(/^__Host-crm_sid=[A-Za-z0-9_-]{43}$/);
    expect(attributes.sort()).toEqual(['HttpOnly', 'Path=/', 'SameSite=Strict', 'Secure']);
  });

  it('a made-up or malformed cookie value is simply signed out', async () => {
    const client = newClient(app());
    client.cookie = 'A'.repeat(43);
    expect((await client.gql(ME)).code).toBe('UNAUTHENTICATED');
    client.cookie = '{"$ne":null}';
    const state = await client.gql<{ authState: StageData }>(AUTH_STATE);
    expect(state.data?.authState.stage).toBeNull();
  });
});

describe('session stage', () => {
  it('a TOTP_CHALLENGE session calling me gets UNAUTHENTICATED; authState tells the stage', async () => {
    const user = await makeUser();
    const { client } = await clientWith(user.id, { stage: 'TOTP_CHALLENGE' });
    expect((await client.gql(ME)).code).toBe('UNAUTHENTICATED');
    const state = await client.gql<{ authState: StageData }>(AUTH_STATE);
    expect(state.data?.authState).toEqual({ stage: 'TOTP_CHALLENGE', me: null });
  });

  it('a FULL session cannot call the staged sign-in steps', async () => {
    const { client } = await signedInAs(app(), 'SALES_REP');
    expect((await client.gql(VERIFY_TOTP, { code: '123456' })).code).toBe('WRONG_STAGE');
  });

  it('a pre-FULL session lives 10 minutes, a FULL one 12 hours', async () => {
    const user = await makeUser();
    const client = newClient(app());
    await client.gql(SIGN_IN, { email: user.email, password: TEST_PASSWORD });
    const pre = await sessions().findOne({ userId: new Types.ObjectId(user.id) });
    expect(pre!.absoluteExpiresAt.getTime() - Date.now()).toBeLessThanOrEqual(10 * MIN);
    expect(pre!.absoluteExpiresAt.getTime() - Date.now()).toBeGreaterThan(9 * MIN);
    await client.gql(VERIFY_TOTP, { code: await totpNow(user.totpSecret!) });
    const rows = await sessions()
      .find({ userId: new Types.ObjectId(user.id) })
      .toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.stage).toBe('FULL');
    expect(rows[0]!.absoluteExpiresAt.getTime() - Date.now()).toBeGreaterThan(12 * 60 * MIN - MIN);
  });
});

describe('session expiry', () => {
  it('idle 8 hours ends a FULL session; 7 h 59 min does not', async () => {
    const user = await makeUser();
    const fresh = await clientWith(user.id, { lastSeenAt: new Date(Date.now() - 479 * MIN) });
    expect((await fresh.client.gql(ME)).code).toBeNull();
    const idle = await clientWith(user.id, { lastSeenAt: new Date(Date.now() - 480 * MIN - 1000) });
    expect((await idle.client.gql(ME)).code).toBe('UNAUTHENTICATED');
    expect(await sessions().findOne({ _id: new Types.ObjectId(idle.sessionId) })).toBeNull();
  });

  it('activity moves lastSeenAt, at most once a minute', async () => {
    const user = await makeUser();
    const old = new Date(Date.now() - 5 * MIN);
    const { client, sessionId } = await clientWith(user.id, { lastSeenAt: old });
    await client.gql(ME);
    const first = (await sessions().findOne({ _id: new Types.ObjectId(sessionId) }))!.lastSeenAt;
    expect(first.getTime()).toBeGreaterThan(old.getTime());
    await client.gql(ME);
    const second = (await sessions().findOne({ _id: new Types.ObjectId(sessionId) }))!.lastSeenAt;
    expect(second.getTime()).toBe(first.getTime());
  });

  it('the absolute limit ends a session however active it is', async () => {
    const user = await makeUser();
    const { client } = await clientWith(user.id, {
      absoluteExpiresAt: new Date(Date.now() - 1000),
    });
    expect((await client.gql(ME)).code).toBe('UNAUTHENTICATED');
  });

  it('a session with a lower epoch than the user, or of a disabled user, is dead', async () => {
    const user = await makeUser();
    const { client } = await clientWith(user.id);
    expect((await client.gql(ME)).code).toBeNull();
    await usersPort.bumpSessionEpoch(user.id);
    expect((await client.gql(ME)).code).toBe('UNAUTHENTICATED');

    const other = await makeUser();
    const second = await clientWith(other.id);
    await mongoose.connection
      .collection('users')
      .updateOne({ _id: new Types.ObjectId(other.id) }, { $set: { status: 'DISABLED' } });
    expect((await second.client.gql(ME)).code).toBe('UNAUTHENTICATED');
  });
});

describe('ending sessions', () => {
  it('signOut ends only this session and clears the cookie', async () => {
    const user = await makeUser();
    const a = await clientWith(user.id);
    const b = await clientWith(user.id);
    const res = await a.client.gql(SIGN_OUT);
    expect(res.setCookie[0]).toMatch(/^__Host-crm_sid=; .*Max-Age=0/);
    expect((await a.client.gql(ME)).code).toBe('UNAUTHENTICATED');
    expect((await b.client.gql(ME)).code).toBeNull();
    expect((await newClient(app()).gql(SIGN_OUT)).code).toBe('UNAUTHENTICATED');
  });

  it("signOutEverywhere in one client makes a second client's next call UNAUTHENTICATED", async () => {
    const user = await makeUser();
    const a = await clientWith(user.id);
    const b = await clientWith(user.id);
    const bystander = await signedInAs(app(), 'SALES_REP');
    expect((await b.client.gql(ME)).code).toBeNull();
    const res = await a.client.gql<{ signOutEverywhere: boolean }>(SIGN_OUT_EVERYWHERE);
    expect(res.data?.signOutEverywhere).toBe(true);
    expect((await b.client.gql(ME)).code).toBe('UNAUTHENTICATED');
    expect((await a.client.gql(ME)).code).toBe('UNAUTHENTICATED');
    expect((await bystander.client.gql(ME)).code).toBeNull();
    const stored = await mongoose.connection.collection('users').findOne({ email: user.email });
    expect(stored?.sessionEpoch).toBe(1);
  });

  it('changePassword keeps this session, ends the others, and the old password stops working', async () => {
    const user = await makeUser();
    const a = await clientWith(user.id);
    const b = await clientWith(user.id);
    const next = 'sampung mga daliri kamay at paa';
    const wrong = await a.client.gql(CHANGE_PASSWORD, { current: 'hindi ito yun', next });
    expect(wrong.code).toBe('INVALID_CREDENTIALS');
    const weak = await a.client.gql(CHANGE_PASSWORD, { current: TEST_PASSWORD, next: 'maikli' });
    expect(weak.code).toBe('WEAK_PASSWORD');
    const same = await a.client.gql(CHANGE_PASSWORD, {
      current: TEST_PASSWORD,
      next: TEST_PASSWORD,
    });
    expect(same.code).toBe('WEAK_PASSWORD');

    const before = a.client.cookie;
    const ok = await a.client.gql<{ changePassword: boolean }>(CHANGE_PASSWORD, {
      current: TEST_PASSWORD,
      next,
    });
    expect(ok.data?.changePassword).toBe(true);
    expect(a.client.cookie).not.toBe(before);
    expect((await a.client.gql(ME)).code).toBeNull();
    expect((await b.client.gql(ME)).code).toBe('UNAUTHENTICATED');

    const fresh = newClient(app());
    expect((await fresh.gql(SIGN_IN, { email: user.email, password: TEST_PASSWORD })).code).toBe(
      'INVALID_CREDENTIALS',
    );
    const signIn = await fresh.gql<{ signIn: StageData }>(SIGN_IN, {
      email: user.email,
      password: next,
    });
    expect(signIn.data?.signIn.stage).toBe('TOTP_CHALLENGE');
  });
});
