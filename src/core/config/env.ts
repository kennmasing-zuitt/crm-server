import { existsSync } from 'node:fs';

import { z } from 'zod';

// The only place that reads process.env (enforced by eslint). Add new variables here.
// A local .env (gitignored) is loaded when present; real environment variables win over it.
// Tests never read it: they get their values from vitest.config.ts.
if (process.env.NODE_ENV !== 'test' && existsSync('.env')) process.loadEnvFile('.env');

const flag = (fallback: boolean) =>
  z
    .enum(['true', 'false'])
    .default(fallback ? 'true' : 'false')
    .transform((v) => v === 'true');

const blankAsUnset = (v: unknown) => (v === '' ? undefined : v);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  /** Interface to listen on. Loopback by default; set the Tailscale address to share on the tailnet. */
  HOST: z.string().min(1).default('127.0.0.1'),
  /** MongoDB connection string; must name a replica set (transactions) and a database. */
  MONGO_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/crm?replicaSet=rs0'),
  /** Exact origin the browser loads the client from; the Origin header must equal it. */
  APP_ORIGIN: z.url().default('http://localhost:5173'),
  /** true: cookie __Host-crm_sid with Secure. false (plain http only): cookie crm_sid. */
  COOKIE_SECURE: flag(true),
  /** 32 random bytes, base64. Seals TOTP secrets at rest. */
  TOTP_ENC_KEY: z
    .string()
    .refine((v) => Buffer.from(v, 'base64').length === 32, 'must be 32 bytes, base64 encoded'),
  /** Folder of the built client; when set, Express serves it with an SPA fallback. */
  CLIENT_DIST: z.preprocess(blankAsUnset, z.string().optional()),
  /** Email of the first Super Admin created by `npm run seed -- --bootstrap`. */
  BOOTSTRAP_ADMIN_EMAIL: z.preprocess(blankAsUnset, z.email().optional()),
  /** Password of every demo account created by `npm run seed`. */
  SEED_DEMO_PASSWORD: z.preprocess(blankAsUnset, z.string().min(12).optional()),
  /** Root of the deterministic demo TOTP secrets: base32(HMAC-SHA256(root, email))[0..32]. */
  SEED_TOTP_ROOT: z.preprocess(blankAsUnset, z.string().min(16).optional()),
  /** File (mode 600, appended) that receives the demo otpauth URIs. Never printed to stdout. */
  SEED_SECRETS_FILE: z.preprocess(blankAsUnset, z.string().default('.seed-secrets.txt')),
  /** Number of reverse proxies in front of the server (0 = none), for the client IP. */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
  throw new Error(`Invalid environment (see .env.example):\n${lines.join('\n')}`);
}

export const env = parsed.data;
export type Env = typeof env;
