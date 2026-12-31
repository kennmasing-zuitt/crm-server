#!/usr/bin/env node
// Wave-4 ownership (plan C section 6, LESSONS rule 26). Fails closed.
//   main, s0/*, staff/*  -> unrestricted (slice 0 and Staff PRs).
//   w4/<key>             -> every changed path must be owned by OWNERS.json[<key>]; an unknown
//                           <key> FAILS (a typo must not switch the check off).
//   anything else        -> FAILS: name the branch w4/<key>, s0/* or staff/*.
// A glob with a leading "!" takes paths away again (the frozen SDL/port/model files).
//
// --coverage: every file under src/mods/** is owned by exactly one w4 key, is frozen (removed by
// a "!" glob), or sits in a platform module (Staff). 0 unowned, 0 double-owned, or FAIL.
//
// Usage: node scripts/check-ownership.mjs [--branch <name>] [--base <ref>] [--files a,b,c]
//        node scripts/check-ownership.mjs --coverage [--files a,b,c]
//   --files replaces `git diff --name-only <base>...HEAD` / `git ls-files src/mods` (tests).
//   --owners <path> reads another OWNERS.json (tests and prove-rules).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Modules built in slice 0 and owned by Staff afterwards; no w4 key may claim them. */
export const PLATFORM_MODULES = ['roles', 'users', 'auth', 'audit', 'timeline', 'search'];
const UNRESTRICTED = [/^main$/, /^s0\//, /^staff\//];

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const list = (raw) =>
  raw
    .split(/[\n,]/)
    .map((f) => f.trim())
    .filter(Boolean);

function globToRegExp(glob) {
  const body = glob
    .split(/(\*\*\/|\*\*|\*)/)
    .map((part) => {
      if (part === '**/') return '(?:.*/)?';
      if (part === '**') return '.*';
      if (part === '*') return '[^/]*';
      return part.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('');
  return new RegExp(`^${body}$`);
}

const allowed = (globs) => globs.filter((g) => !g.startsWith('!')).map(globToRegExp);
const denied = (globs) =>
  globs.filter((g) => g.startsWith('!')).map((g) => globToRegExp(g.slice(1)));

export function isOwned(path, globs) {
  return allowed(globs).some((r) => r.test(path)) && !denied(globs).some((r) => r.test(path));
}

/** Paths a key's "!" globs freeze: matched by an allow glob and taken away again. */
export const isFrozen = (path, globs) =>
  allowed(globs).some((r) => r.test(path)) && denied(globs).some((r) => r.test(path));

/** { unowned, doubled } over `files` for the w4 keys in `owners`. */
export function coverage(files, owners) {
  const unowned = [];
  const doubled = [];
  for (const file of files.filter((f) => f.startsWith('src/mods/'))) {
    const mod = file.split('/')[2];
    const keys = Object.keys(owners).filter((k) => isOwned(file, owners[k]));
    if (keys.length > 1) doubled.push(`${file} (${keys.join(', ')})`);
    if (PLATFORM_MODULES.includes(mod)) {
      if (keys.length) doubled.push(`${file} (platform module claimed by ${keys.join(', ')})`);
      continue;
    }
    if (mod === 'index.ts') continue; // the module registry (Staff-owned)
    const frozen = Object.values(owners).some((globs) => isFrozen(file, globs));
    if (!keys.length && !frozen) unowned.push(file);
  }
  return { unowned, doubled };
}

function main() {
  const owners = JSON.parse(readFileSync(arg('owners') ?? 'OWNERS.json', 'utf8'));
  const listed = arg('files');

  if (process.argv.includes('--coverage')) {
    const files = list(listed ?? git('ls-files', 'src/mods'));
    const { unowned, doubled } = coverage(files, owners);
    for (const f of unowned) console.error(`check-ownership: UNOWNED ${f}`);
    for (const f of doubled) console.error(`check-ownership: DOUBLE-OWNED ${f}`);
    if (unowned.length || doubled.length) {
      console.error(
        `check-ownership: coverage FAILED (${unowned.length} unowned, ${doubled.length} double-owned).`,
      );
      process.exit(1);
    }
    console.log(`check-ownership: coverage ok, ${files.length} files, 0 unowned, 0 double-owned.`);
    return;
  }

  const branch = arg('branch') || git('rev-parse', '--abbrev-ref', 'HEAD');
  if (UNRESTRICTED.some((r) => r.test(branch))) {
    console.log(`check-ownership: "${branch}" is unrestricted (main, s0/*, staff/*).`);
    return;
  }
  const match = /^w4\/([a-z0-9-]+)$/.exec(branch);
  if (!match) {
    console.error(
      `check-ownership: branch "${branch}" is not w4/<key>, s0/* or staff/*. FAIL (closed).`,
    );
    process.exit(1);
  }
  const key = match[1];
  if (!Object.hasOwn(owners, key)) {
    console.error(
      `check-ownership: "${key}" is not an OWNERS.json key (${Object.keys(owners).join(', ')}). FAIL.`,
    );
    process.exit(1);
  }
  const files = list(
    listed ?? git('diff', '--name-only', `${arg('base') || 'origin/main'}...HEAD`),
  );
  const foreign = files.filter((f) => !isOwned(f, owners[key]));
  for (const f of foreign) {
    console.error(
      `check-ownership: ${f} is outside ${key}. Owned paths: ${owners[key].join(', ')}. ` +
        'A change to a frozen file goes through Staff as a separate PR to main.',
    );
  }
  if (foreign.length) process.exit(1);
  console.log(`check-ownership: ${files.length} changed files, all owned by ${key}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
