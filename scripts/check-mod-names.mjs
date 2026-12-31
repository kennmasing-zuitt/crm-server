#!/usr/bin/env node
// Every folder under src/mods must be a plain lowercase slug. The boundary rules build regular
// expressions from the folder name, so a name like "user.v1" would silently match "user-v1".
// Usage: node scripts/check-mod-names.mjs [--json]   (run from the app folder)
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const MODS = 'src/mods';
const NAME = /^[a-z][a-z0-9-]*$/;
const FIX = 'Rename the folder to lowercase letters, digits and hyphens, starting with a letter.';

const dir = join(process.cwd(), MODS);
const violations = existsSync(dir)
  ? readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !NAME.test(entry.name))
      .map((entry) => ({ rule: 'mod-folder-name', path: `${MODS}/${entry.name}`, fix: FIX }))
  : [];

if (process.argv.includes('--json')) {
  console.log(JSON.stringify(violations));
} else {
  for (const v of violations) console.error(`error ${v.rule}: ${v.path}\n  ${v.fix}`);
}
process.exitCode = violations.length ? 1 : 0;
