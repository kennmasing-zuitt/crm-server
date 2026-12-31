import type { IResolvers } from '@graphql-tools/utils';

import { notImplemented } from './errors/AppError.js';
import type { TimelineActor, TimelineWriter } from './ports.js';

export type { PortCaller, RequestContext } from './graphql/context.js';
export type * from './ports.js';
export type * from './providers.js';

export interface SeedContext {
  /** Password for every demo account (SEED_DEMO_PASSWORD). */
  demoPassword: string;
  /** SEED_TOTP_ROOT: demo TOTP secrets are base32(HMAC-SHA256(root, email))[0..32]. */
  totpRoot: string;
  /** Reference instant for relative seed dates (stale deals, due dates): the run's start. */
  now: Date;
  /** stdout: progress lines. Never a password, code or otpauth URI. */
  log: (line: string) => void;
  /** The mode-600 secrets file (SEED_SECRETS_FILE): otpauth URIs and nothing else. */
  secret: (line: string) => void;
  /** Seeded history goes through the real timeline service, written as `actor`. */
  timelineAs: (actor: TimelineActor) => TimelineWriter;
}

/** What every feature module exports from its index.ts and registers in src/mods/index.ts. */
export interface AppModule {
  name: string;
  /** resource:action keys (src/mods/roles/table.ts) this module's SDL and services check. */
  permissions: readonly string[];
  resolvers: IResolvers;
  /** Idempotent demo data (upsert by seedId). Called by src/seed/run.ts in registry order. */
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
