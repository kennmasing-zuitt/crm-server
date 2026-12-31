import mongoose from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeUser, TEST_PASSWORD } from '../../../test/factories/users.js';
import { newClient, totpNow, useTestApp } from '../../../test/harness.js';
import { gqlAs, type SignedIn, signedInAs } from '../../../test/session.js';
import { ME, SIGN_IN } from './docs.js';

const { app } = useTestApp();
afterEach(() => {
  vi.useRealTimers();
});

const READ = `{ securitySettings { idleMinutes lockoutThreshold lockoutMinutes version } }`;
const UPDATE = `mutation ($input: SecuritySettingsInput!, $v: Int!, $code: String) {
  updateSecuritySettings(input: $input, expectedVersion: $v, stepUpCode: $code) {
    idleMinutes lockoutThreshold lockoutMinutes version
  }
}`;
type Settings = {
  idleMinutes: number;
  lockoutThreshold: number;
  lockoutMinutes: number;
  version: number;
};

async function current(who: SignedIn): Promise<Settings> {
  const res = await gqlAs<{ securitySettings: Settings }>(who, READ);
  return res.data!.securitySettings;
}

async function save(who: SignedIn, input: Omit<Settings, 'version'>) {
  const { version } = await current(who);
  const code = await totpNow(who.user.totpSecret!);
  return gqlAs<{ updateSecuritySettings: Settings }>(who, UPDATE, { input, v: version, code });
}

describe('security settings (singleton, Super Admin only)', () => {
  it('reads the defaults: idle 480 min, 5 tries, 15 min; only security:manage may read', async () => {
    const superAdmin = await signedInAs(app(), 'SUPER_ADMIN');
    expect(await current(superAdmin)).toEqual({
      idleMinutes: 480,
      lockoutThreshold: 5,
      lockoutMinutes: 15,
      version: 0,
    });
    for (const roleKey of ['REGULAR_ADMIN', 'SUPPORT_ADMIN', 'VIEWER'] as const) {
      const other = await signedInAs(app(), roleKey);
      expect((await gqlAs(other, READ)).code, roleKey).toBe('FORBIDDEN');
    }
  });

  it('saving needs a fresh step-up code; bounds are enforced; versions protect edits', async () => {
    const superAdmin = await signedInAs(app(), 'SUPER_ADMIN');
    const input = { idleMinutes: 240, lockoutThreshold: 6, lockoutMinutes: 20 };
    const noCode = await gqlAs(superAdmin, UPDATE, { input, v: 0 });
    expect(noCode.code).toBe('STEP_UP_REQUIRED');
    for (const bad of [
      { ...input, idleMinutes: 14 },
      { ...input, idleMinutes: 481 },
      { ...input, lockoutThreshold: 2 },
      { ...input, lockoutThreshold: 11 },
      { ...input, lockoutMinutes: 4 },
      { ...input, lockoutMinutes: 61 },
    ]) {
      const res = await gqlAs(superAdmin, UPDATE, { input: bad, v: 0, code: '000000' });
      expect(res.code, JSON.stringify(bad)).toBe('VALIDATION_ERROR');
    }
    const saved = await save(superAdmin, input);
    expect(saved.data?.updateSecuritySettings).toEqual({ ...input, version: 1 });
    const events = await mongoose.connection
      .collection('audit_events')
      .find({ action: 'security.settings-update' })
      .toArray();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ category: 'SECURITY', outcome: 'SUCCESS' });
    expect(events[0]?.meta).toEqual({
      changed: ['idleMinutes', 'lockoutThreshold', 'lockoutMinutes'],
      version: 1,
    });
  });

  it('a stale expectedVersion is VERSION_CONFLICT with the current version', async () => {
    const superAdmin = await signedInAs(app(), 'SUPER_ADMIN');
    const { version } = await current(superAdmin);
    const code = await totpNow(superAdmin.user.totpSecret!);
    const input = { idleMinutes: 480, lockoutThreshold: 5, lockoutMinutes: 15 };
    const res = await gqlAs(superAdmin, UPDATE, { input, v: version + 5, code });
    expect(res.code).toBe('VERSION_CONFLICT');
    expect(res.errors[0]?.extensions.currentVersion).toBe(version);
  });

  it('the lockout threshold and duration come from the settings', async () => {
    const superAdmin = await signedInAs(app(), 'SUPER_ADMIN');
    await save(superAdmin, { idleMinutes: 480, lockoutThreshold: 3, lockoutMinutes: 7 });
    const target = await makeUser({ roleKey: 'MARKETING' });
    const attempt = (password: string) =>
      newClient(app()).gql(SIGN_IN, { email: target.email, password });
    for (let n = 1; n <= 3; n += 1) {
      expect((await attempt('mali ang password na ito')).code).toBe('INVALID_CREDENTIALS');
    }
    const locked = await attempt(TEST_PASSWORD);
    expect(locked.code).toBe('ACCOUNT_LOCKED');
    const wait = Number(locked.errors[0]?.extensions.retryAfterSeconds);
    expect(wait).toBeGreaterThan(6 * 60);
    expect(wait).toBeLessThanOrEqual(7 * 60);
    const lockouts = await mongoose.connection
      .collection('audit_events')
      .countDocuments({ action: 'auth.lockout', targetId: new mongoose.Types.ObjectId(target.id) });
    expect(lockouts).toBe(1);
  });

  it('idle sign-out follows idleMinutes (fake clock): 14 min alive, 15 min signed out', async () => {
    const superAdmin = await signedInAs(app(), 'SUPER_ADMIN');
    await save(superAdmin, { idleMinutes: 15, lockoutThreshold: 5, lockoutMinutes: 15 });
    const rep = await signedInAs(app(), 'SALES_REP');
    const start = Date.now();
    vi.useFakeTimers({ toFake: ['Date'], now: start + 14 * 60_000 });
    expect((await gqlAs(rep, ME)).code).toBeNull();
    // That request moved lastSeenAt to start + 14 min; 15 more minutes of silence ends it.
    vi.setSystemTime(start + 29 * 60_000 + 1000);
    expect((await gqlAs(rep, ME)).code).toBe('UNAUTHENTICATED');
    vi.useRealTimers();
    // A second Super Admin restores the default (each code works once per account and step).
    const other = await signedInAs(app(), 'SUPER_ADMIN');
    await save(other, { idleMinutes: 480, lockoutThreshold: 5, lockoutMinutes: 15 });
  });
});
