import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import mongoose from 'mongoose';
import { afterAll, describe, expect, it } from 'vitest';

import { env } from '../core/config/env.js';
import { modules } from '../mods/index.js';
import { base32, DEMO_ACCOUNTS, demoEmail, demoTotpSecret } from '../shared/seed/demo.js';
import { seedId } from '../shared/seed/seedId.js';
import { freshDbName } from '../test/harness.js';

// One fresh database for the child processes, next to the per-file test databases.
const dbName = freshDbName('seed');
const url = new URL(env.MONGO_URI);
url.pathname = `/${dbName}`;
const uri = url.toString();
const dir = mkdtempSync(join(tmpdir(), 'crm-seed-'));
const secretsFile = join(dir, 'secrets.txt');
const DEMO_PASSWORD = 'tatlong bibe sa sapa';
const TOTP_ROOT = randomBytes(24).toString('base64url');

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

describe('demo derivations (the client e2e derives the same values)', () => {
  it('pins the TOTP secret and seedId against an independent computation', () => {
    // Python: base64.b32encode(hmac.new(root, email, sha256).digest())[:32]
    expect(demoTotpSecret('seed-totp-root-for-tests-only-0001', 'rep@crm.local')).toBe(
      'ZLA7LM4FH2WVUOAT2SNMUJKZ7RNBZ5CO',
    );
    // Python: hashlib.sha256(b'users:rep@crm.local').digest()[:12].hex()
    expect(String(seedId('users:rep@crm.local'))).toBe('7ec0f2c77b36210e916663b0');
    expect(base32(new Uint8Array([0xff]))).toBe('74');
    expect(demoTotpSecret('r', ' Rep@CRM.local ')).toBe(demoTotpSecret('r', 'rep@crm.local'));
  });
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
    expect(second.out.match(/^ {2}[a-z]+(-[a-z]+){4}$/gm)).toBeNull();
  }, 60_000);

  it('--bootstrap without BOOTSTRAP_ADMIN_EMAIL fails with the variable name', () => {
    const result = seed(['--bootstrap'], { BOOTSTRAP_ADMIN_EMAIL: '' });
    expect(result.status).toBe(1);
    expect(result.err).toContain('BOOTSTRAP_ADMIN_EMAIL');
  });

  it('demo data is refused in production and needs SEED_DEMO_PASSWORD and SEED_TOTP_ROOT', () => {
    const production = seed([], {
      NODE_ENV: 'production',
      SEED_DEMO_PASSWORD: DEMO_PASSWORD,
      SEED_TOTP_ROOT: TOTP_ROOT,
    });
    expect(production.status).toBe(1);
    expect(production.err).toContain('not seeded in production');
    const noPassword = seed([], { SEED_TOTP_ROOT: TOTP_ROOT });
    expect(noPassword.status).toBe(1);
    expect(noPassword.err).toContain('SEED_DEMO_PASSWORD');
    const noRoot = seed([], { SEED_DEMO_PASSWORD: DEMO_PASSWORD });
    expect(noRoot.status).toBe(1);
    expect(noRoot.err).toContain('SEED_TOTP_ROOT');
  }, 60_000);

  it('runs every registered seed in registry order; otpauth URIs only in the mode-600 file', () => {
    const vars = { SEED_DEMO_PASSWORD: DEMO_PASSWORD, SEED_TOTP_ROOT: TOTP_ROOT };
    const result = seed([], vars);
    expect(result.err).toBe('');
    expect(result.status).toBe(0);
    const lines = result.out.trim().split('\n');
    expect(lines.filter((line) => line.startsWith('seeded: '))).toEqual(
      modules.filter((mod) => mod.seed).map((mod) => `seeded: ${mod.name}`),
    );
    for (const account of DEMO_ACCOUNTS) expect(result.out).toContain(demoEmail(account));
    for (const secretWord of ['otpauth', 'secret=', DEMO_PASSWORD, TOTP_ROOT]) {
      expect(result.out.includes(secretWord), secretWord).toBe(false);
    }

    expect(statSync(secretsFile).mode & 0o777).toBe(0o600);
    const uris = readFileSync(secretsFile, 'utf8').trim().split('\n');
    expect(uris).toHaveLength(DEMO_ACCOUNTS.length);
    expect(uris[0]).toMatch(/^super@crm\.local {2}otpauth:\/\/totp\/CRM:super%40crm\.local\?/);

    const again = seed([], vars);
    expect(again.status).toBe(0);
    expect(again.out).toContain('(exists, unchanged)');
    expect(readFileSync(secretsFile, 'utf8').trim().split('\n')).toHaveLength(DEMO_ACCOUNTS.length);
  }, 90_000);

  it('a missing TOTP_ENC_KEY stops the process with a readable message', () => {
    const result = seed(['--bootstrap'], { TOTP_ENC_KEY: 'too-short' });
    expect(result.status).not.toBe(0);
    expect(result.err).toMatch(/TOTP_ENC_KEY: must be 32 bytes, base64 encoded/);
  });
});
