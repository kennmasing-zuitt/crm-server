import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { newClient, useTestApp } from '../../../test/harness.js';
import { signedInAs } from '../../../test/session.js';
import {
  PERMISSION_KEYS,
  PERMISSIONS,
  permissionsContract,
  ROLE_KEYS,
  type RoleKey,
  rolesPort,
} from '../index.js';

const { app } = useTestApp();
const ADMINS = ['SUPER_ADMIN', 'REGULAR_ADMIN', 'SUPPORT_ADMIN'] as const;
const USERS = ['SALES_MANAGER', 'SALES_REP', 'MARKETING', 'SUPPORT_AGENT', 'VIEWER'] as const;
const CATALOG = `{ roleCatalog { key label kind rank home permissions } }`;
const as = (roleKey: RoleKey) => ({
  principal: { roleKey },
  permissions: new Set<string>(rolesPort.permissionsFor(roleKey)),
});

// Plan C section 4, transcribed independently of table.ts: key -> the 8 letters in ROLE_KEYS order.
const PLAN_C: Record<string, string> = {
  'contacts:read': 'AAATOAAA',
  'contacts:write': 'AA-TO-A-',
  'companies:read': 'AAATOAAA',
  'companies:write': 'AA-TO---',
  'deals:read': 'AAATO--A',
  'deals:write': 'AA-TO---',
  'deals:reassign': 'AA-T----',
  'forecast:read': 'AAATO--A',
  'activities:read': 'AAATO-AA',
  'activities:write': 'AA-TO-A-',
  'tickets:read': 'AAA---AA',
  'tickets:write': 'AA----A-',
  'tickets:assign': 'AA------',
  'tickets:configure': 'AA------',
  'segments:read': 'AAA--A-A',
  'segments:write': 'AA---A--',
  'campaigns:read': 'AAA--A-A',
  'campaigns:write': 'AA---A--',
  'campaigns:send': 'AA---A--',
  'outbox:read': 'AAA--A--',
  'analytics:read': 'AAAA-AAA',
  'ai:use': 'AA-AAAA-',
  'users:read': 'AAA-----',
  'users:manage': 'AA------',
  'users:manage-admins': 'A-------',
  'users:unlock': 'AAA-----',
  'users:reset-totp': 'AAA-----',
  'security:manage': 'A-------',
  'audit:read': 'A-------',
};
const LETTER = { ALL: 'A', TEAM: 'T', OWN: 'O' } as const;

describe('permission table (plan C section 4)', () => {
  it('has exactly the plan C keys, each shaped resource:action with a label', () => {
    expect([...PERMISSION_KEYS].sort()).toEqual(Object.keys(PLAN_C).sort());
    for (const p of PERMISSIONS) {
      expect(p.key).toMatch(/^[a-z]+:[a-z-]+$/);
      expect(p.label.length, p.key).toBeGreaterThan(0);
    }
  });

  it('gives every role exactly the plan C scope letter for every key', () => {
    for (const key of PERMISSION_KEYS) {
      const letters = ROLE_KEYS.map((roleKey) => {
        const scope = rolesPort.scopesFor(roleKey).get(key);
        return scope ? LETTER[scope] : '-';
      }).join('');
      expect(letters, key).toBe(PLAN_C[key]);
    }
  });

  it('DECISIONS row 13: sales roles cannot read tickets; Viewer cannot use AI', () => {
    expect(rolesPort.holds('SALES_MANAGER', 'tickets:read')).toBe(false);
    expect(rolesPort.holds('SALES_REP', 'tickets:read')).toBe(false);
    expect(rolesPort.holds('VIEWER', 'ai:use')).toBe(false);
  });

  it('labels, kinds, ranks, homes; an unknown role key is an error, not a default', () => {
    expect(ROLE_KEYS.map((r) => [r, rolesPort.kindOf(r), rolesPort.rankOf(r)])).toEqual([
      ['SUPER_ADMIN', 'ADMIN', 3],
      ['REGULAR_ADMIN', 'ADMIN', 2],
      ['SUPPORT_ADMIN', 'ADMIN', 1],
      ['SALES_MANAGER', 'USER', 0],
      ['SALES_REP', 'USER', 0],
      ['MARKETING', 'USER', 0],
      ['SUPPORT_AGENT', 'USER', 0],
      ['VIEWER', 'USER', 0],
    ]);
    expect(ADMINS.map((r) => rolesPort.homeOf(r))).toEqual(Array(3).fill('/admin/accounts'));
    expect(rolesPort.homeOf('MARKETING')).toBe('/segments');
    expect(rolesPort.homeOf('SALES_REP')).toBe('/today');
    expect(rolesPort.teamRoles()).toEqual(['SALES_MANAGER', 'SALES_REP']);
    expect(rolesPort.isRoleKey('ADMIN')).toBe(false);
    expect(() => rolesPort.permissionsFor('ADMIN')).toThrow(/Unknown role key/);
  });

  it('contract/permissions.json is the table as generated (run npm run gen after a change)', () => {
    const committed = JSON.parse(readFileSync('contract/permissions.json', 'utf8'));
    expect(committed).toEqual(permissionsContract());
  });
});

describe('rank rule canManage (graft 3, DECISIONS row 13)', () => {
  it('a caller acts only on strictly lower ranks; Super Admin also on Super Admin', () => {
    const expected: Record<RoleKey, readonly RoleKey[]> = {
      SUPER_ADMIN: ROLE_KEYS,
      REGULAR_ADMIN: ['SUPPORT_ADMIN', ...USERS],
      SUPPORT_ADMIN: [...USERS],
      SALES_MANAGER: [],
      SALES_REP: [],
      MARKETING: [],
      SUPPORT_AGENT: [],
      VIEWER: [],
    };
    for (const actor of ROLE_KEYS) {
      const allowed = ROLE_KEYS.filter((target) => rolesPort.canManage(as(actor), target));
      expect(allowed, actor).toEqual([...expected[actor]]);
    }
  });

  it('Regular Admin cannot act on another Regular Admin; no principal acts on nobody', () => {
    expect(rolesPort.canManage(as('REGULAR_ADMIN'), 'REGULAR_ADMIN')).toBe(false);
    expect(rolesPort.canManage({ principal: null, permissions: new Set() }, 'VIEWER')).toBe(false);
  });
});

describe('roleCatalog', () => {
  it('holders of users:read read the eight roles; others are refused', async () => {
    for (const roleKey of ADMINS) {
      const { client } = await signedInAs(app(), roleKey);
      const res = await client.gql<{ roleCatalog: { key: string; rank: number }[] }>(CATALOG);
      expect(res.data?.roleCatalog.map((r) => r.key)).toEqual([...ROLE_KEYS]);
      expect(res.data?.roleCatalog[1]).toMatchObject({ key: 'REGULAR_ADMIN', rank: 2 });
    }
    for (const roleKey of USERS) {
      const { client } = await signedInAs(app(), roleKey);
      expect((await client.gql(CATALOG)).code, roleKey).toBe('FORBIDDEN');
    }
    expect((await newClient(app()).gql(CATALOG)).code).toBe('UNAUTHENTICATED');
  });
});
