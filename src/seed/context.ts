import type { PortCaller, SeedContext } from '../core/module.js';
import type { TimelineHook } from '../core/providers.js';
import { recordAccess, type RecordProviders } from '../compose/recordAccess.js';
import { recordProviders } from '../compose/records.js';
import { timelineHooks } from '../compose/timelineHooks.js';
import { PERMISSION_KEYS, rolesPort } from '../mods/roles/index.js';
import { timelinePort } from '../mods/timeline/index.js';
import { seedId } from '../shared/seed/seedId.js';

/** What the runner supplies; the rest of SeedContext is built here. */
export type SeedBase = Pick<SeedContext, 'demoPassword' | 'totpRoot' | 'now' | 'log' | 'secret'>;

/**
 * The seed caller (DECISIONS 19): every permission key at ALL, the top role, no team. It is not a
 * stored account. A DENIED audit through it is a seed bug and throws; other audits are dropped
 * (seeding is not a person reading records).
 */
export function seedCaller(): PortCaller {
  const caller: PortCaller = {
    requestId: 'seed',
    principal: {
      id: String(seedId('users:seed-runner')),
      email: 'seed-runner@crm.local',
      roleKey: rolesPort.topRole(),
      name: { given: 'Seed', family: 'Runner' },
      team: null,
      lastSignInAt: null,
    },
    permissions: new Set<string>(PERMISSION_KEYS),
    scopes: new Map(PERMISSION_KEYS.map((key) => [key, 'ALL' as const])),
    teamMemberIds: async () => [],
    audit: async (event) => {
      if (event.outcome === 'DENIED') {
        throw new Error(
          `seed caller was refused: ${event.action} (${event.reason ?? 'no reason'})`,
        );
      }
    },
    records: { canRead: async () => false, describe: async () => [] },
  };
  caller.records = recordAccess(caller, recordProviders);
  return caller;
}

/** The SeedContext every module seed receives (src/seed/run.ts). */
export function seedContext(
  base: SeedBase,
  options: { records?: RecordProviders; hooks?: readonly TimelineHook[] } = {},
): SeedContext {
  const caller = seedCaller();
  if (options.records) caller.records = recordAccess(caller, options.records);
  const hooks = options.hooks ?? timelineHooks;
  return {
    ...base,
    timelineAs: (actor) => timelinePort.writerFor(actor, hooks),
    seedCaller: caller,
    describe: (refs) => caller.records.describe(refs),
  };
}
