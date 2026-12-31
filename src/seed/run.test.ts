import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import mongoose from 'mongoose';
import { afterAll, describe, expect, it } from 'vitest';

import { env } from '../core/config/env.js';
import { ROLE_KEYS } from '../mods/roles/index.js';
import { freshDbName } from '../test/harness.js';
import { demoEmail } from './demo.js';

// One fresh database for the child processes, next to the per-file test databases.
const dbName = freshDbName('seed');
const url = new URL(env.MONGO_URI);
url.pathname = `/${dbName}`;
const uri = url.toString();
const dir = mkdtempSync(join(tmpdir(), 'crm-seed-'));
const secretsFile = join(dir, 'secrets.txt');
const DEMO_PASSWORD = 'tatlong bibe sa sapa';

function seed(args: string[], extra: Record<string, string> = {}) {
  const result = spawnSync(
    process.execPath,
    ['node_modules/tsx/dist/cli.mjs', 'src/seed/run.ts', ...args],
    {
      encoding: 'utf8',
      env: {
        NODE_ENV: 'test',
        MONGO_URI: uri,
        TOTP_ENC_KEY: randomBytes(32).toString('base64'),
        BOOTSTRAP_ADMIN_EMAIL: 'owner@crm.local',
        SEED_SECRETS_FILE: secretsFile,
        ...extra,
      },
    },
  );
  return { status: result.status, out: result.stdout, err: result.stderr };
}

afterAll(async () => {
  rmSync(dir, { recursive: true, force: true });
  const connection = await mongoose.createConnection(uri).asPromise();
  if (connection.name !== dbName) throw new Error(`refusing to drop ${connection.name}`);
  await connection.dropDatabase();
  await connection.close();
});

describe('npm run seed', () => {
  it('--bootstrap creates the Super Admin and prints the temporary password once', () => {
    const first = seed(['--bootstrap']);
    expect(first.err).toBe('');
    expect(first.status).toBe(0);
    expect(first.out).toContain('Super Admin created: owner@crm.local');
    expect(first.out.match(/^ {2}[a-z]+(-[a-z]+){4}$/gm)).toHaveLength(1);

    const second = seed(['--bootstrap']);
    expect(second.status).toBe(0);
    expect(second.out).toContain('A Super Admin already exists. Nothing was changed.');
    expect(second.out).not.toMatch(/[a-z]+(-[a-z]+){4}/);
    // Two full seed processes back to back: over 20 s when the host is loaded.
  }, 60_000);

  it('--bootstrap without BOOTSTRAP_ADMIN_EMAIL fails with the variable name', () => {
    const result = seed(['--bootstrap'], { BOOTSTRAP_ADMIN_EMAIL: '' });
    expect(result.status).toBe(1);
    expect(result.err).toContain('BOOTSTRAP_ADMIN_EMAIL');
  });

  it('demo data is refused in production and needs SEED_DEMO_PASSWORD', () => {
    const production = seed([], { NODE_ENV: 'production', SEED_DEMO_PASSWORD: DEMO_PASSWORD });
    expect(production.status).toBe(1);
    expect(production.err).toContain('not seeded in production');
    const noPassword = seed([]);
    expect(noPassword.status).toBe(1);
    expect(noPassword.err).toContain('SEED_DEMO_PASSWORD');
    // Two seed processes back to back, as above.
  }, 60_000);

  it('seeds one account per role in registry order; otpauth URIs only in the mode-600 file', () => {
    const result = seed([], { SEED_DEMO_PASSWORD: DEMO_PASSWORD });
    expect(result.err).toBe('');
    expect(result.status).toBe(0);
    const lines = result.out.trim().split('\n');
    expect(lines.filter((line) => line.startsWith('seeded: '))).toEqual(
      ['roles', 'users', 'audit', 'auth'].map((name) => `seeded: ${name}`),
    );
    for (const roleKey of ROLE_KEYS) expect(result.out).toContain(demoEmail(roleKey));
    expect(result.out).not.toMatch(/otpauth|secret=/);
    expect(result.out).not.toContain(DEMO_PASSWORD);

    expect(statSync(secretsFile).mode & 0o777).toBe(0o600);
    const uris = readFileSync(secretsFile, 'utf8').trim().split('\n');
    expect(uris).toHaveLength(ROLE_KEYS.length);
    expect(uris[0]).toMatch(
      /^super-admin@crm\.local {2}otpauth:\/\/totp\/CRM:super-admin%40crm\.local\?/,
    );

    const again = seed([], { SEED_DEMO_PASSWORD: DEMO_PASSWORD });
    expect(again.status).toBe(0);
    expect(again.out).toContain('(exists, unchanged)');
    expect(readFileSync(secretsFile, 'utf8').trim().split('\n')).toHaveLength(ROLE_KEYS.length);
    // The whole demo seed in a child process, twice: over 20 s when the host is loaded.
  }, 60_000);

  it('a missing TOTP_ENC_KEY stops the process with a readable message', () => {
    const result = seed(['--bootstrap'], { TOTP_ENC_KEY: 'too-short' });
    expect(result.status).not.toBe(0);
    expect(result.err).toMatch(/TOTP_ENC_KEY: must be 32 bytes, base64 encoded/);
  });
});
