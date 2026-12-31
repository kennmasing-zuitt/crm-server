import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

// Every audit action the server can write. The client's Audit page has one label per action
// (crm-client src/mods/audit/labels.ts, whose test holds the same list): add a label there when
// this list grows.
const ACTIONS = [
  'auth.lockout',
  'auth.password-change',
  'auth.sign-in',
  'auth.sign-out',
  'auth.sign-out-everywhere',
  'auth.totp',
  'auth.totp-enrol',
  'security.denied-permission',
  'security.denied-rank',
  'security.denied-scope',
  'security.settings-update',
  'users.change-role',
  'users.create',
  'users.reset-totp',
  'users.set-status',
  'users.temp-password',
  'users.unlock',
  'users.update',
  'users.view',
];

const SRC = join(dirname(fileURLToPath(import.meta.url)), '../../..');
// auditDefaults (core/graphql/auditEvent.ts) refuses any other module prefix.
const LITERAL = /['"`]((?:auth|users|security)\.[a-z]+(?:-[a-z]+)*)['"`]/g;
const DENIED = '`security.denied-${reason.toLowerCase()}`';

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      return ['tests', 'test', 'generated'].includes(entry.name) ? [] : sources(path);
    }
    const product = /\.(ts|graphql)$/.test(entry.name) && !entry.name.endsWith('.test.ts');
    return product ? [path] : [];
  });
}

describe('audit actions', () => {
  it('the list is every action literal in product code, plus one denied-* per DenyReason', () => {
    const found = new Set<string>();
    let denied = 0;
    for (const path of sources(SRC)) {
      const text = readFileSync(path, 'utf8');
      for (const match of text.matchAll(LITERAL)) found.add(match[1]!);
      if (text.includes(DENIED)) denied += 1;
    }
    expect(denied, `${DENIED} in auditDenied (shared/authz/scope.ts)`).toBe(1);
    const reasons = /enum DenyReason \{([^}]*)\}/
      .exec(readFileSync(join(SRC, 'mods/audit/audit.graphql'), 'utf8'))![1]!
      .match(/[A-Z]+/g)!;
    expect(reasons).toEqual(['PERMISSION', 'SCOPE', 'RANK']);
    for (const reason of reasons) found.add(`security.denied-${reason.toLowerCase()}`);
    expect([...found].sort()).toEqual(ACTIONS);
  });
});
