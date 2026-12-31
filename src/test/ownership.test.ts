import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { coverage, PLATFORM_MODULES } from '../../scripts/check-ownership.mjs';
import { modules } from '../mods/index.js';

const SCRIPT = resolve('scripts/check-ownership.mjs');
const fixture = mkdtempSync(join(tmpdir(), 'crm-owners-'));
const OWNERS = {
  's-people': ['src/mods/contacts/**', '!src/mods/contacts/contacts.port.ts'],
  's-pipeline': ['src/mods/deals/**', '!src/mods/deals/deals.port.ts'],
};
writeFileSync(join(fixture, 'OWNERS.json'), JSON.stringify(OWNERS));
afterAll(() => rmSync(fixture, { recursive: true, force: true }));

const run = (args: string[]) => {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', cwd: fixture });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
};
const branch = (name: string, files: string[]) =>
  run(['--branch', name, '--files', files.join(',')]);

describe('scripts/check-ownership.mjs (fails closed)', () => {
  it('w4/<key> inside its paths passes', () => {
    const result = branch('w4/s-people', [
      'src/mods/contacts/service/create.ts',
      'src/mods/contacts/tests/create.test.ts',
    ]);
    expect(result.output).toMatch(/2 changed files, all owned by s-people/);
    expect(result.status).toBe(0);
  });

  it("w4/<key> touching another key's path or a frozen file fails, naming the file", () => {
    const result = branch('w4/s-people', [
      'src/mods/contacts/service/create.ts',
      'src/mods/deals/service/move.ts',
    ]);
    expect(result.status).toBe(1);
    expect(result.output).toMatch(/src\/mods\/deals\/service\/move\.ts is outside s-people/);
    for (const file of [
      'src/mods/contacts/contacts.port.ts',
      'src/mods/index.ts',
      'src/core/graphql/guard.ts',
      'package.json',
    ]) {
      expect(branch('w4/s-people', [file]).status, file).toBe(1);
    }
  });

  it('an unknown key or an unknown branch shape fails (a typo never switches the check off)', () => {
    const typo = branch('w4/people', ['src/mods/contacts/a.ts']);
    expect(typo.status).toBe(1);
    expect(typo.output).toMatch(/"people" is not an OWNERS.json key \(s-people, s-pipeline\)/);
    for (const name of ['slice/1-contacts', 'fix/typo', 'w4/', 'W4/s-people', 'feature/x']) {
      expect(branch(name, ['src/mods/contacts/a.ts']).status, name).toBe(1);
    }
  });

  it('main, s0/* and staff/* are unrestricted', () => {
    for (const name of ['main', 's0/platform', 'staff/freeze-ports']) {
      expect(branch(name, ['package.json', 'src/core/graphql/guard.ts']).status, name).toBe(0);
    }
  });

  it('--coverage: unowned and double-owned paths fail; frozen and platform files are fine', () => {
    const ok = coverage(
      [
        'src/mods/contacts/service/a.ts',
        'src/mods/contacts/contacts.port.ts',
        'src/mods/users/service/b.ts',
        'src/mods/index.ts',
      ],
      OWNERS,
    );
    expect(ok).toEqual({ unowned: [], doubled: [] });
    const bad = coverage(
      ['src/mods/tickets/service/x.ts', 'src/mods/deals/a.ts', 'src/mods/auth/b.ts'],
      { ...OWNERS, 's-extra': ['src/mods/deals/**', 'src/mods/auth/**'] },
    );
    expect(bad.unowned).toEqual(['src/mods/tickets/service/x.ts']);
    expect(bad.doubled).toEqual([
      'src/mods/deals/a.ts (s-pipeline, s-extra)',
      'src/mods/auth/b.ts (platform module claimed by s-extra)',
    ]);
    const cli = run(['--coverage', '--files', 'src/mods/tickets/x.ts']);
    expect(cli.status).toBe(1);
    expect(cli.output).toMatch(/UNOWNED src\/mods\/tickets\/x\.ts/);
  });

  it('the real OWNERS.json: 0 unowned and 0 double-owned files, every feature module owned', () => {
    const owners = JSON.parse(readFileSync('OWNERS.json', 'utf8')) as Record<string, string[]>;
    const result = spawnSync(process.execPath, [SCRIPT, '--coverage'], { encoding: 'utf8' });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const features = modules.map((m) => m.name).filter((n) => !PLATFORM_MODULES.includes(n));
    for (const name of features) {
      const keys = Object.keys(owners).filter((k) => owners[k]!.includes(`src/mods/${name}/**`));
      expect(keys, name).toHaveLength(1);
    }
  });
});
