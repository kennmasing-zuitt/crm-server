import type { IResolvers } from '@graphql-tools/utils';

import { notImplemented } from './errors/AppError.js';

export interface SeedContext {
  /** Password for every demo account (SEED_DEMO_PASSWORD). */
  demoPassword: string;
  /** stdout: progress lines. Never a password, code or otpauth URI. */
  log: (line: string) => void;
  /** The mode-600 secrets file (SEED_SECRETS_FILE): otpauth URIs and nothing else. */
  secret: (line: string) => void;
}

/** What every feature module exports from its index.ts and registers in src/mods/index.ts. */
export interface AppModule {
  name: string;
  /** resource:action strings this module checks, e.g. 'users:manage'. */
  permissions: readonly string[];
  resolvers: IResolvers;
  /** Idempotent demo data (upsert by a natural key). Called by src/seed/run.ts in registry order. */
  seed?: (ctx: SeedContext) => Promise<void>;
}

/** Resolvers for root fields a later slice fills in: each throws NOT_IMPLEMENTED. */
export function stubs(fields: readonly string[]): Record<string, () => never> {
  return Object.fromEntries(
    fields.map((field) => [
      field,
      () => {
        throw notImplemented(field);
      },
    ]),
  );
}
