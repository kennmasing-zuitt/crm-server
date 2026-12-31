import { appendFileSync, chmodSync, closeSync, openSync } from 'node:fs';

import { env } from '../core/config/env.js';
import { connectDb, disconnectDb } from '../core/db/connect.js';
import { timelineHooks } from '../compose/timelineHooks.js';
import { modules } from '../mods/index.js';
import { timelinePort } from '../mods/timeline/index.js';
import { usersPort } from '../mods/users/index.js';

// npm run seed                  demo data from every module's seed.ts (never in production)
// npm run seed -- --bootstrap   only the first Super Admin, from BOOTSTRAP_ADMIN_EMAIL
const log = (line: string) => console.log(line);

async function bootstrap(): Promise<void> {
  if (!env.BOOTSTRAP_ADMIN_EMAIL) {
    throw new Error("Set BOOTSTRAP_ADMIN_EMAIL in .env to the first Super Admin's email.");
  }
  const issued = await usersPort.bootstrapSuperAdmin(env.BOOTSTRAP_ADMIN_EMAIL);
  if (!issued) {
    log('A Super Admin already exists. Nothing was changed.');
    return;
  }
  // Printed once, never stored in the clear. It must be changed at first sign-in.
  log(`Super Admin created: ${env.BOOTSTRAP_ADMIN_EMAIL}`);
  log(`Temporary password (shown once, valid until ${issued.expiresAt.toISOString()}):`);
  log(`  ${issued.value}`);
}

/** Appends to the secrets file, created (or tightened) to mode 600 before the first line. */
function secretsWriter(path: string): (line: string) => void {
  closeSync(openSync(path, 'a', 0o600));
  chmodSync(path, 0o600);
  return (line) => appendFileSync(path, `${line}\n`);
}

async function demo(): Promise<void> {
  if (env.NODE_ENV === 'production') {
    throw new Error('Demo data is not seeded in production. Use: npm run seed -- --bootstrap');
  }
  if (!env.SEED_DEMO_PASSWORD) {
    throw new Error('Set SEED_DEMO_PASSWORD in .env (at least 12 characters).');
  }
  if (!env.SEED_TOTP_ROOT) {
    throw new Error('Set SEED_TOTP_ROOT in .env (at least 16 characters).');
  }
  const secret = secretsWriter(env.SEED_SECRETS_FILE);
  const ctx = {
    demoPassword: env.SEED_DEMO_PASSWORD,
    totpRoot: env.SEED_TOTP_ROOT,
    now: new Date(),
    log,
    secret,
    timelineAs: (actor: { id: string; name: string }) =>
      timelinePort.writerFor(actor, timelineHooks),
  };
  for (const mod of modules) {
    if (!mod.seed) continue;
    await mod.seed(ctx);
    log(`seeded: ${mod.name}`);
  }
  log(`Authenticator URIs of new demo accounts: ${env.SEED_SECRETS_FILE} (mode 600)`);
}

let failed = false;
try {
  await connectDb();
  await (process.argv.includes('--bootstrap') ? bootstrap() : demo());
} catch (error) {
  failed = true;
  console.error(error instanceof Error ? error.message : error);
} finally {
  await disconnectDb();
}
process.exitCode = failed ? 1 : 0;
