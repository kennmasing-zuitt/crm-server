import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

const SCRIPT = resolve('scripts/check-ownership.mjs');
// A sample slice table; the real OWNERS.json is filled by slice 0.
const fixture = mkdtempSync(join(tmpdir(), 'crm-owners-'));
writeFileSync(
  join(fixture, 'OWNERS.json'),
  JSON.stringify({
    's1-contacts': ['src/mods/contacts/**', '!src/mods/contacts/contacts.port.ts'],
    's2-deals': ['src/mods/deals/**', '!src/mods/deals/deals.port.ts'],
  }),
);
afterAll(() => rmSync(fixture, { recursive: true, force: true }));

const run = (branch: string, files: string[], cwd = fixture) => {
  const result = spawnSync(
    process.execPath,
    [SCRIPT, '--branch', branch, '--files', files.join(',')],
    { encoding: 'utf8', cwd },
  );
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
};

describe('scripts/check-ownership.mjs', () => {
  it('the repository OWNERS.json is empty until slice 0 fills it: nothing is restricted', () => {
    expect(JSON.parse(readFileSync('OWNERS.json', 'utf8'))).toEqual({});
    const result = run('slice/1-contacts', ['src/core/graphql/guard.ts'], process.cwd());
    expect(result.output).toMatch(/slice 1 has no entry in OWNERS.json, not restricted/);
    expect(result.status).toBe(0);
  });

  it('accepts a diff inside the slice', () => {
    const result = run('slice/1-contacts', [
      'src/mods/contacts/service/create.ts',
      'src/mods/contacts/tests/create.test.ts',
      'src/mods/contacts/contacts.graphql',
      'src/mods/contacts/index.ts',
    ]);
    expect(result.output).toMatch(/4 changed files, all owned by s1-contacts/);
    expect(result.status).toBe(0);
  });

  it("rejects a diff that touches another slice's path, naming the file", () => {
    const result = run('slice/1-contacts', [
      'src/mods/contacts/service/create.ts',
      'src/mods/deals/service/move.ts',
    ]);
    expect(result.status).toBe(1);
    expect(result.output).toMatch(
      /src\/mods\/deals\/service\/move\.ts is outside slice s1-contacts/,
    );
    expect(result.output).not.toMatch(/contacts\/service\/create\.ts is outside/);
  });

  it.each([
    ['slice/1-contacts', 'src/mods/contacts/contacts.port.ts'],
    ['slice/1-contacts', 'src/core/graphql/guard.ts'],
    ['slice/1-contacts', 'package.json'],
    ['slice/2-deals', 'src/mods/index.ts'],
    ['slice/2-deals', 'src/mods/deals/deals.port.ts'],
  ])('%s may not change the frozen file %s', (branch, file) => {
    expect(run(branch, [file]).status).toBe(1);
  });

  it('does not restrict a slice without an entry, or a branch that is not a slice', () => {
    for (const branch of ['slice/0-skeleton', 'slice/6-integration', 'main', 'fix/typo']) {
      expect(run(branch, ['package.json', 'src/core/graphql/guard.ts']).status, branch).toBe(0);
    }
  });
});
