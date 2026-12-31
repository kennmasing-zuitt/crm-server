import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';

import { buildSchema } from 'graphql';
import { describe, expect, it } from 'vitest';

import { ERROR_CODES } from '../../core/errors/codes.js';
import { modules } from '../../mods/index.js';
import { PERMISSION_KEYS } from '../../mods/roles/index.js';
import { BASE_SDL } from '../../test/fixtures/sdl.js';
import { rootFields } from '../../test/fixtures/operations.js';
import { composeGraph, readSchema } from '../graph.js';

const sdl = readSchema();
const schema = buildSchema(sdl);
const graph = composeGraph();
// Plan C section 7: roles, users, auth, audit, timeline, search come first, in this order.
const PLATFORM_ORDER = ['roles', 'users', 'auth', 'audit', 'timeline', 'search'];

describe('the composed contract', () => {
  it('is generated, never committed: schema.graphql and src/generated are not tracked', () => {
    const tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n');
    expect(tracked.filter((f) => f === 'schema.graphql' || f.startsWith('src/generated/'))).toEqual(
      [],
    );
    expect(tracked).toContain('src/mods/users/users.graphql');
  });

  it('registers every module folder that has SDL exactly once, in plan C seed order', () => {
    const names = modules.map((m) => m.name);
    expect(new Set(names).size).toBe(names.length);
    const withSdl = readdirSync('src/mods', { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(`src/mods/${d.name}/${d.name}.graphql`))
      .map((d) => d.name);
    expect([...names].sort()).toEqual(withSdl.sort());
    for (const name of names) expect(sdl).toContain(`# ---- src/mods/${name}/${name}.graphql`);
    const platform = names.filter((n) => PLATFORM_ORDER.includes(n));
    expect(platform).toEqual(PLATFORM_ORDER.filter((n) => names.includes(n)));
  });

  it('every root field has an @auth rule and a guarded resolver', () => {
    const fields = [...rootFields(schema, 'Query'), ...rootFields(schema, 'Mutation')];
    expect(graph.rules).toHaveLength(fields.length);
    for (const rule of graph.rules) {
      expect(typeof graph.resolvers[rule.type]?.[rule.field], `${rule.type}.${rule.field}`).toBe(
        'function',
      );
    }
  });

  it('boot fails with a clear message when a module adds a root field without @auth', () => {
    const typeDefs = `${sdl}\nextend type Query { unguardedReport: String! }`;
    expect(() => composeGraph({ typeDefs })).toThrow(
      /Query\.unguardedReport has no @auth directive/,
    );
  });

  it('boot fails with a clear message when a root field has no resolver', () => {
    const typeDefs = `${BASE_SDL}\nextend type Query { lonely: String! @auth(requires: "public") }`;
    expect(() => composeGraph({ typeDefs, modules: [] })).toThrow(/Query\.lonely has no resolver/);
  });

  it('every permission key in an @auth is in the registry, and every module lists its keys', () => {
    const used = graph.rules.flatMap((r) =>
      r.requires.kind === 'permission' ? [r.requires.key] : [],
    );
    const declared = new Set(modules.flatMap((m) => m.permissions));
    for (const key of used) {
      expect(PERMISSION_KEYS).toContain(key);
      expect(declared.has(key), `${key} is not in any module's permissions`).toBe(true);
    }
  });

  it('every users mutation and the single-account read carry a users.* @audit', () => {
    const audited = graph.rules.filter(
      (r) =>
        (r.type === 'Mutation' &&
          r.requires.kind === 'permission' &&
          r.requires.key.startsWith('users:')) ||
        (r.type === 'Query' && r.field === 'account'),
    );
    expect(audited.map((r) => r.field).sort()).toEqual([
      'account',
      'changeAccountRole',
      'createAccount',
      'issueTemporaryPassword',
      'resetTotp',
      'setAccountStatus',
      'unlockAccount',
      'updateAccount',
    ]);
    for (const rule of audited) expect(String(rule.audit), rule.field).toMatch(/^users\.[a-z-]+$/);
  });

  it('the error code list has no duplicates and includes the codes the guard raises', () => {
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
    for (const code of ['UNAUTHENTICATED', 'FORBIDDEN', 'WRONG_STAGE', 'RATE_LIMITED']) {
      expect(ERROR_CODES).toContain(code);
    }
  });
});
