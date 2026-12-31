import { createHash } from 'node:crypto';

import mongoose from 'mongoose';
import QRCode from 'qrcode';
import { describe, expect, it } from 'vitest';

import {
  newClient,
  type TestClient,
  totpNow,
  useTestApp,
  wrongCode,
} from '../../../test/harness.js';
import { totpUri } from '../../../shared/crypto/totp.js';
import { usersPort } from '../../users/index.js';
import { QR_SIZE_PX } from '../service/totp.js';
import {
  AUTH_STATE,
  BEGIN_ENROLMENT,
  CONFIRM_ENROLMENT,
  ME,
  SET_NEW_PASSWORD,
  SIGN_IN,
  SIGN_OUT,
  type StageData,
  VERIFY_TOTP,
} from './docs.js';

const { app } = useTestApp();
const EMAIL = 'mlsantos@crm.local';
const NEW_PASSWORD = 'bagong taon sa baguio 26';

const rows = (collection: string) => mongoose.connection.collection(collection).find({}).toArray();

describe('first sign-in of the bootstrapped Super Admin, then a second sign-in', () => {
  let client: TestClient;
  let temporary = '';
  let secret = '';
  let enrolmentCode = '';

  it('bootstrap creates one Super Admin with a five-word temporary password, once', async () => {
    client = newClient(app());
    const issued = await usersPort.bootstrapSuperAdmin(EMAIL);
    expect(issued?.value).toMatch(/^[a-z]+(-[a-z]+){4}$/);
    expect(issued!.expiresAt.getTime() - Date.now()).toBeGreaterThan(71 * 3600 * 1000);
    temporary = issued!.value;
    expect(await usersPort.bootstrapSuperAdmin('someone.else@crm.local')).toBeNull();
    const [user] = await rows('users');
    expect(user?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user?.passwordHash).not.toBe(temporary);
  });

  it('signed out: authState has no stage and me is UNAUTHENTICATED', async () => {
    const state = await client.gql<{ authState: StageData }>(AUTH_STATE);
    expect(state.data?.authState).toEqual({ stage: null, me: null });
    expect((await client.gql(ME)).code).toBe('UNAUTHENTICATED');
  });

  it('temporary password -> PASSWORD_CHANGE, with no access to anything else', async () => {
    const res = await client.gql<{ signIn: StageData }>(SIGN_IN, {
      email: EMAIL,
      password: temporary,
    });
    expect(res.data?.signIn).toEqual({ stage: 'PASSWORD_CHANGE', me: null });
    expect((await client.gql(ME)).code).toBe('UNAUTHENTICATED');
    expect((await client.gql(BEGIN_ENROLMENT)).code).toBe('WRONG_STAGE');
    expect((await client.gql(VERIFY_TOTP, { code: '123456' })).code).toBe('WRONG_STAGE');
  });

  it('forced new password: weak ones refused, a good one moves to TOTP_ENROLMENT with a new cookie', async () => {
    const before = client.cookie;
    expect((await client.gql(SET_NEW_PASSWORD, { p: 'maikli' })).code).toBe('WEAK_PASSWORD');
    expect((await client.gql(SET_NEW_PASSWORD, { p: temporary })).code).toBe('WEAK_PASSWORD');
    const res = await client.gql<{ setNewPassword: StageData }>(SET_NEW_PASSWORD, {
      p: NEW_PASSWORD,
    });
    expect(res.data?.setNewPassword).toEqual({ stage: 'TOTP_ENROLMENT', me: null });
    expect(client.cookie).not.toBe(before);
    expect((await client.gql(SET_NEW_PASSWORD, { p: NEW_PASSWORD })).code).toBe('WRONG_STAGE');
    expect((await client.gql(ME)).code).toBe('UNAUTHENTICATED');
  });

  it('QR enrolment returns an SVG QR of the otpauth URI and the grouped manual key', async () => {
    expect((await client.gql(VERIFY_TOTP, { code: '123456' })).code).toBe('WRONG_STAGE');
    const res = await client.gql<{ beginTotpEnrolment: { qrSvg: string; manualKey: string } }>(
      BEGIN_ENROLMENT,
    );
    const enrolment = res.data!.beginTotpEnrolment;
    expect(enrolment.manualKey).toMatch(/^([A-Z2-7]{4} )+[A-Z2-7]{1,4}$/);
    secret = enrolment.manualKey.replace(/ /g, '');
    expect(secret.length).toBeGreaterThanOrEqual(16);
    // The QR is exactly the code of otpauth://totp/CRM:<email>?secret=<that key>.
    const expected = await QRCode.toString(totpUri(secret, EMAIL), {
      type: 'svg',
      width: QR_SIZE_PX,
      margin: 1,
    });
    expect(enrolment.qrSvg).toBe(expected);
    expect(totpUri(secret, EMAIL)).toMatch(/^otpauth:\/\/totp\/CRM:mlsantos%40crm\.local\?/);
  });

  it('a wrong code is refused; the right code lands in FULL as Super Admin', async () => {
    const wrong = await wrongCode(secret);
    expect((await client.gql(CONFIRM_ENROLMENT, { code: wrong })).code).toBe('INVALID_TOTP_CODE');
    enrolmentCode = await totpNow(secret);
    const before = client.cookie;
    const res = await client.gql<{ confirmTotpEnrolment: StageData }>(CONFIRM_ENROLMENT, {
      code: enrolmentCode,
    });
    expect(res.data?.confirmTotpEnrolment.stage).toBe('FULL');
    expect(res.data?.confirmTotpEnrolment.me).toMatchObject({
      email: EMAIL,
      roleKey: 'SUPER_ADMIN',
      roleLabel: 'Super Admin',
    });
    expect(res.data?.confirmTotpEnrolment.me?.permissions).toContain('users:manage-admins');
    expect(client.cookie).not.toBe(before);
    const me = await client.gql<{ me: { email: string } }>(ME);
    expect(me.data?.me.email).toBe(EMAIL);
  });

  it('the database holds a sealed secret and a token hash, never the secret or the cookie', async () => {
    const user = await mongoose.connection.collection('users').findOne({ email: EMAIL });
    expect(user?.totp.secretEnc).toMatch(/^k1\.[\w-]+\.[\w-]+\.[\w-]+$/);
    expect(user?.totp.secretEnc.includes(secret)).toBe(false);
    expect(Object.keys(user?.totp ?? {})).not.toContain('secret');
    expect(user?.totp.pendingSecretEnc).toBeUndefined();
    expect(user?.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    const sessions = await rows('sessions');
    const hashes = sessions.map((s) => s.tokenHash);
    expect(hashes).not.toContain(client.cookie);
    expect(hashes).toContain(createHash('sha256').update(client.cookie!).digest('hex'));
  });

  it('sign-out ends the session', async () => {
    const res = await client.gql<{ signOut: boolean }>(SIGN_OUT);
    expect(res.data?.signOut).toBe(true);
    expect(client.cookie).toBeNull();
    expect((await client.gql(ME)).code).toBe('UNAUTHENTICATED');
  });

  it('the temporary password works once only', async () => {
    const res = await client.gql(SIGN_IN, { email: EMAIL, password: temporary });
    expect(res.code).toBe('INVALID_CREDENTIALS');
  });

  it('second sign-in asks for a code, not a QR; the enrolment code cannot be replayed', async () => {
    const res = await client.gql<{ signIn: StageData }>(SIGN_IN, {
      email: EMAIL,
      password: NEW_PASSWORD,
    });
    expect(res.data?.signIn).toEqual({ stage: 'TOTP_CHALLENGE', me: null });
    expect((await client.gql(BEGIN_ENROLMENT)).code).toBe('WRONG_STAGE');
    expect((await client.gql(CONFIRM_ENROLMENT, { code: enrolmentCode })).code).toBe('WRONG_STAGE');
    expect((await client.gql(VERIFY_TOTP, { code: enrolmentCode })).code).toBe('INVALID_TOTP_CODE');
  });

  it('a fresh code completes sign-in; the same code used twice is INVALID_TOTP_CODE', async () => {
    const fresh = await totpNow(secret, 1);
    const ok = await client.gql<{ verifyTotp: StageData }>(VERIFY_TOTP, { code: fresh });
    expect(ok.data?.verifyTotp.stage).toBe('FULL');

    const second = newClient(app());
    await second.gql(SIGN_IN, { email: EMAIL, password: NEW_PASSWORD });
    expect((await second.gql(VERIFY_TOTP, { code: fresh })).code).toBe('INVALID_TOTP_CODE');
    expect((await second.gql(ME)).code).toBe('UNAUTHENTICATED');
  });

  it('writes AUTH audit events for the failures and the successes, without secrets', async () => {
    const events = await mongoose.connection.collection('audit_events').find({}).toArray();
    const seen = events.map((e) => `${e.action}:${e.outcome}`);
    expect(seen).toEqual(
      expect.arrayContaining([
        'auth.sign-in:SUCCESS',
        'auth.sign-in:FAILURE',
        'auth.password-change:SUCCESS',
        'auth.totp-enrol:FAILURE',
        'auth.totp-enrol:SUCCESS',
        'auth.totp:FAILURE',
        'auth.sign-out:SUCCESS',
      ]),
    );
    expect(events.every((e) => e.category === 'AUTH')).toBe(true);
    // meta holds ids and codes only: no submitted value is stored in any field of any event.
    for (const event of events) {
      expect(
        Object.keys(event.meta ?? {}).filter((k) => !['code', 'after', 'forced'].includes(k)),
      ).toEqual([]);
      const values = Object.values(event.meta ?? {}).map(String);
      for (const hidden of [temporary, NEW_PASSWORD, secret, enrolmentCode]) {
        expect(values).not.toContain(hidden);
      }
    }
  });
});
