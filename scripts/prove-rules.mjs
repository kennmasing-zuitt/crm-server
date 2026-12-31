#!/usr/bin/env node
// prove-rules (LESSONS rules 24, 26): a rule nobody has seen fail may not work. For every lint,
// boundary, line-cap, ownership and role-literal rule this plants ONE violation in a temporary
// copy of the checkout (os.tmpdir, never the checkout itself), runs the real tool with JSON
// output where it has one, and expects that rule to fire on that file. Exit 1 if any rule stays
// silent. The copy is removed afterwards.
// Usage: node scripts/prove-rules.mjs [--keep]   (run from the repo root)
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve('.');
const bin = (name) => join(ROOT, 'node_modules', '.bin', name);

const ESLINT = {
  env: 'Do not read process.env here.',
  role: 'Check a permission, never a role',
  roleLiteral: 'Role names appear only in src/mods/roles',
  computedImport: 'Use a literal module path',
  date: 'A UTC date is not a business date',
  stub: "Tests never assert 'NOT_IMPLEMENTED'",
  serialized: 'Negative assertions name the field',
};

// [id, tool, file, contents, expectation]. Each file is planted alone, so a hit is that rule's.
const ROLE = ['SALES', 'REP'].join('_');
const STUB = ['NOT', 'IMPLEMENTED'].join('_');
const PLANTS = [
  [
    'eslint: process.env outside env.ts',
    'eslint',
    'src/mods/contacts/zzproof.ts',
    'export const x = process.env.ZZ;\n',
    ESLINT.env,
  ],
  [
    'eslint: env through globalThis',
    'eslint',
    'src/mods/contacts/zzproof.ts',
    "export const x = globalThis['process'];\n",
    ESLINT.env,
  ],
  [
    'eslint: role check',
    'eslint',
    'src/mods/deals/zzproof.ts',
    'export const r = (u: { role: string }) => u.role;\n',
    ESLINT.role,
  ],
  [
    'eslint: role-literal',
    'eslint',
    'src/mods/deals/zzproof.ts',
    `export const k = '${ROLE}';\n`,
    ESLINT.roleLiteral,
  ],
  [
    'eslint: role-literal in a template',
    'eslint',
    'src/core/zzproof.ts',
    `export const k = \`${ROLE}\`;\n`,
    ESLINT.roleLiteral,
  ],
  [
    'eslint: computed import',
    'eslint',
    'src/compose/zzproof.ts',
    'export const m = (p: string) => import(p);\n',
    ESLINT.computedImport,
  ],
  [
    'eslint: UTC date slice',
    'eslint',
    'src/mods/tickets/zzproof.ts',
    'export const d = new Date().toISOString().slice(0, 10);\n',
    ESLINT.date,
  ],
  [
    'eslint: toISOString().split',
    'eslint',
    'src/mods/tickets/zzproof.ts',
    "export const d = new Date().toISOString().split('T')[0];\n",
    ESLINT.date,
  ],
  [
    'eslint: NOT_IMPLEMENTED in a test',
    'eslint',
    'src/mods/contacts/tests/zzproof.test.ts',
    `import { expect, it } from 'vitest';\nit('x', () => expect('a').toBe('${STUB}'));\n`,
    ESLINT.stub,
  ],
  [
    'eslint: negative assertion on JSON.stringify',
    'eslint',
    'src/test/zzproof.test.ts',
    "import { expect, it } from 'vitest';\nit('x', () => expect(JSON.stringify({})).not.toContain('k'));\n",
    ESLINT.serialized,
  ],
  [
    'eslint: no-console in app code',
    'eslint',
    'src/mods/mail/zzproof.ts',
    "console.log('x');\nexport {};\n",
    { ruleId: 'no-console' },
  ],
  [
    'eslint: inline disable is ignored',
    'eslint',
    'src/mods/mail/zzproof.ts',
    "// eslint-disable-next-line no-console\nconsole.log('x');\nexport {};\n",
    { ruleId: 'no-console' },
  ],
  [
    'boundary: edge not in ALLOWED',
    'depcruise',
    'src/mods/mail/zzproof.ts',
    "export * from '../contacts/index.js';\n",
    'mod-mail-allowed-imports',
  ],
  [
    'boundary: another module internals',
    'depcruise',
    'src/mods/deals/zzproof.ts',
    "export * from '../contacts/service/zzinner.js';\n",
    'cross-module-through-entry-only',
    { 'src/mods/contacts/service/zzinner.ts': 'export const a = 1;\n' },
  ],
  [
    'boundary: another module db',
    'depcruise',
    'src/mods/deals/zzproof.ts',
    "export * from '../contacts/db/contact.model.js';\n",
    'no-cross-module-db',
  ],
  [
    'boundary: core imports a module',
    'depcruise',
    'src/core/zzproof.ts',
    "export * from '../mods/contacts/index.js';\n",
    'core-and-shared-never-import-mods',
  ],
  [
    'boundary: circular import',
    'depcruise',
    'src/shared/zzproof-a.ts',
    "export * from './zzproof-b.js';\nexport const a = 1;\n",
    'no-circular',
    { 'src/shared/zzproof-b.ts': "export * from './zzproof-a.js';\nexport const b = 1;\n" },
  ],
  [
    'mod-names: folder not a slug',
    'modnames',
    'src/mods/Zz.Proof/index.ts',
    'export {};\n',
    'mod-folder-name',
  ],
  [
    'line-cap: app source over 150',
    'lines',
    'src/mods/ai/zzproof.ts',
    Array.from({ length: 151 }, (_, i) => `export const v${i} = ${i};`).join('\n'),
    'line-cap',
  ],
  [
    'line-cap: test over 300',
    'lines',
    'src/mods/ai/tests/zzproof.test.ts',
    Array.from({ length: 301 }, (_, i) => `// ${i}`).join('\n'),
    'line-cap',
  ],
  [
    'ownership: w4 key touching another key',
    'owner',
    'src/mods/deals/service/zzproof.ts',
    '',
    { branch: 'w4/s-people', want: 'is outside s-people' },
  ],
  [
    'ownership: w4 key changing a frozen port',
    'owner',
    'src/mods/contacts/contacts.port.ts',
    null,
    { branch: 'w4/s-people', want: 'is outside s-people' },
  ],
  [
    'ownership: unknown key fails closed',
    'owner',
    'src/mods/contacts/service/zzproof.ts',
    '',
    { branch: 'w4/s-peple', want: 'is not an OWNERS.json key' },
  ],
  [
    'ownership: unknown branch shape fails closed',
    'owner',
    'src/mods/contacts/service/zzproof.ts',
    '',
    { branch: 'feature/zz', want: 'FAIL (closed)' },
  ],
  ['pr-title: two scopes', 'title', 'feat(deals,tickets): move both', null, 'one scope only'],
  ['pr-title: no scope', 'title', 'fix: something', null, 'a scope is required'],
  [
    'ownership --coverage: unowned module file',
    'coverage',
    'src/mods/zzproof/index.ts',
    'export {};\n',
    'UNOWNED src/mods/zzproof/index.ts',
  ],
];

function copyCheckout() {
  const dir = mkdtempSync(join(tmpdir(), 'crm-prove-rules-'));
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    encoding: 'utf8',
  })
    .split('\n')
    .filter(Boolean);
  for (const file of files) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    try {
      cpSync(file, join(dir, file));
    } catch {
      // a deleted-but-tracked file: nothing to copy
    }
  }
  cpSync('src/generated', join(dir, 'src/generated'), { recursive: true });
  symlinkSync(join(ROOT, 'node_modules'), join(dir, 'node_modules'), 'dir');
  execFileSync('git', ['init', '-q'], { cwd: dir });
  return dir;
}

const run = (cwd, cmd, args) =>
  spawnSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 64 << 20 });
const json = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** Runs the tool on the planted file; returns null when the rule fired there, else why not. */
function check(cwd, tool, file, expect) {
  if (tool === 'eslint') {
    const out = json(
      run(cwd, bin('eslint'), ['--format', 'json', '--no-warn-ignored', file]).stdout,
    );
    const messages = out?.[0]?.messages ?? [];
    const hit = messages.some((m) =>
      typeof expect === 'string' ? m.message.includes(expect) : m.ruleId === expect.ruleId,
    );
    return hit ? null : `eslint said: ${JSON.stringify(messages.map((m) => m.ruleId))}`;
  }
  if (tool === 'depcruise') {
    const res = run(cwd, bin('depcruise'), [
      file,
      '--config',
      '.dependency-cruiser.cjs',
      '--output-type',
      'json',
    ]);
    const violations = json(res.stdout)?.summary?.violations ?? [];
    const hit = violations.some((v) => v.rule.name === expect && v.from === file);
    return hit ? null : `depcruise said: ${JSON.stringify(violations.map((v) => v.rule.name))}`;
  }
  if (tool === 'modnames') {
    const out =
      json(run(cwd, process.execPath, ['scripts/check-mod-names.mjs', '--json']).stdout) ?? [];
    return out.some((v) => v.rule === expect && file.startsWith(v.path))
      ? null
      : `got ${JSON.stringify(out)}`;
  }
  if (tool === 'lines') {
    const out =
      json(run(cwd, process.execPath, ['scripts/line-limits.mjs', '--json']).stdout) ?? [];
    return out.some((v) => v.rule === expect && v.path === file)
      ? null
      : `got ${JSON.stringify(out)}`;
  }
  if (tool === 'owner') {
    const res = run(cwd, process.execPath, [
      'scripts/check-ownership.mjs',
      '--branch',
      expect.branch,
      '--files',
      file,
    ]);
    return res.status === 1 && res.stderr.includes(expect.want)
      ? null
      : `exit ${res.status}: ${res.stdout}${res.stderr}`;
  }
  if (tool === 'coverage') {
    const res = run(cwd, process.execPath, [
      'scripts/check-ownership.mjs',
      '--coverage',
      '--files',
      file,
    ]);
    return res.status === 1 && res.stderr.includes(expect)
      ? null
      : `exit ${res.status}: ${res.stderr}`;
  }
  if (tool === 'title') {
    // `file` is the PR title here: nothing is planted on disk.
    const res = run(cwd, process.execPath, ['scripts/check-pr-title.mjs', file]);
    return res.status === 1 && res.stderr.includes(expect)
      ? null
      : `exit ${res.status}: ${res.stderr}`;
  }
  return `unknown tool ${tool}`;
}

const dir = copyCheckout();
let failed = 0;
try {
  for (const [id, tool, file, contents, expect, extra = {}] of PLANTS) {
    const planted = { ...(contents === null ? {} : { [file]: contents }), ...extra };
    for (const [path, text] of Object.entries(planted)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    const why = check(dir, tool, file, expect);
    for (const path of Object.keys(planted)) rmSync(join(dir, path), { force: true });
    if (path0(file) === 'src/mods/Zz.Proof')
      rmSync(join(dir, 'src/mods/Zz.Proof'), { recursive: true, force: true });
    if (path0(file) === 'src/mods/zzproof')
      rmSync(join(dir, 'src/mods/zzproof'), { recursive: true, force: true });
    if (why) failed += 1;
    console.log(`${why ? 'FAIL' : 'ok  '} ${id}${why ? `\n     ${why}` : ''}`);
  }
} finally {
  if (!process.argv.includes('--keep')) rmSync(dir, { recursive: true, force: true });
}

function path0(file) {
  return file.split('/').slice(0, 3).join('/');
}

if (failed) {
  console.error(`prove-rules: ${failed} of ${PLANTS.length} rules did not fire.`);
  process.exit(1);
}
console.log(`prove-rules: all ${PLANTS.length} planted violations were caught.`);
