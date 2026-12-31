#!/usr/bin/env node
// Prints the current 6-digit code of a demo account, nothing else.
// Usage: node scripts/totp.mjs <email>      e.g. node scripts/totp.mjs rep@crm.local
// Reads SEED_TOTP_ROOT from .env (process.loadEnvFile); the secret is derived exactly as the seed
// derives it (src/shared/seed/demo.ts): base32(HMAC-SHA256(SEED_TOTP_ROOT, email))[0..32].
// Sign each account in at most once per 30-second step: a code is refused the second time.
import { existsSync } from 'node:fs';

import { generate } from 'otplib';

import { demoTotpSecret } from '../src/shared/seed/demo.ts';

const email = process.argv[2];
if (!email || !email.includes('@')) {
  console.error('Usage: node scripts/totp.mjs <email>');
  process.exit(2);
}
if (existsSync('.env')) process.loadEnvFile('.env');
const root = process.env.SEED_TOTP_ROOT;
if (!root) {
  console.error('SEED_TOTP_ROOT is not set (.env).');
  process.exit(2);
}
const code = await generate({
  secret: demoTotpSecret(root, email),
  epoch: Math.floor(Date.now() / 1000),
});
console.log(code);
