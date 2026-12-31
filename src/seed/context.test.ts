import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import type { RecordProvider } from '../core/providers.js';
import { PERMISSION_KEYS } from '../mods/roles/index.js';
import { seedCaller, seedContext } from './context.js';

const base = {
  demoPassword: 'x'.repeat(12),
  totpRoot: 'r'.repeat(16),
  now: new Date(),
  log: () => {},
  secret: () => {},
};

describe('the seed caller (DECISIONS 19)', () => {
  it('holds every permission key at ALL under the top role', () => {
    const caller = seedCaller();
    expect([...caller.permissions].sort()).toEqual([...PERMISSION_KEYS].sort());
    expect(new Set(caller.scopes.values())).toEqual(new Set(['ALL']));
    expect(caller.principal?.roleKey).toBe('SUPER_ADMIN');
  });

  it('throws on a DENIED audit (a seed bug) and drops other audits', async () => {
    const caller = seedCaller();
    await expect(
      caller.audit({ action: 'users.view', outcome: 'SUCCESS' }),
    ).resolves.toBeUndefined();
    await expect(
      caller.audit({ action: 'security.denied-scope', outcome: 'DENIED', reason: 'SCOPE' }),
    ).rejects.toThrow('seed caller was refused: security.denied-scope (SCOPE)');
  });
});

describe('SeedContext.describe', () => {
  it('titles refs of every type through each provider as the seed caller, in input order', async () => {
    const seen: string[] = [];
    const provider = (type: string): RecordProvider => ({
      canRead: async () => true,
      describe: async (ctx, ids) => {
        seen.push(`${type}:${ctx.scopes.get(`${type.toLowerCase()}s:read`) ?? 'none'}`);
        return ids
          .filter((id) => id !== unknown)
          .map((id) => ({ id, title: `${type} ${id.slice(-4)}` }));
      },
    });
    const unknown = new Types.ObjectId().toString();
    const [c, d] = [new Types.ObjectId().toString(), new Types.ObjectId().toString()];
    const ctx = seedContext(base, {
      records: { CONTACT: provider('CONTACT'), DEAL: provider('DEAL') },
    });
    const titled = await ctx.describe([
      { type: 'DEAL', id: d },
      { type: 'CONTACT', id: unknown },
      { type: 'CONTACT', id: c },
      { type: 'TICKET', id: c },
    ]);
    expect(titled).toEqual([
      { type: 'DEAL', id: d, title: `DEAL ${d.slice(-4)}` },
      { type: 'CONTACT', id: c, title: `CONTACT ${c.slice(-4)}` },
    ]);
    expect(seen.sort()).toEqual(['CONTACT:ALL', 'DEAL:ALL']);
    expect(ctx.seedCaller.scopes.get('tickets:read')).toBe('ALL');
  });
});
