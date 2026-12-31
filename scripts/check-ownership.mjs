#!/usr/bin/env node
// A slice branch may change only the paths OWNERS.json gives that slice.
// Branch slice/<n>-<name> maps to the OWNERS.json key starting with "s<n>-". A leading "!" in a
// glob takes paths away again. Branches that are not slice branches, and slices without an
// entry (slice 0, integration), are not restricted.
// Usage: node scripts/check-ownership.mjs [--branch <name>] [--base <ref>] [--files a,b,c]
//   --files replaces `git diff --name-only <base>...HEAD` (used by the test).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();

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

export function isOwned(path, globs) {
  const allow = globs.filter((g) => !g.startsWith('!')).map(globToRegExp);
  const deny = globs.filter((g) => g.startsWith('!')).map((g) => globToRegExp(g.slice(1)));
  return allow.some((r) => r.test(path)) && !deny.some((r) => r.test(path));
}

const branch = arg('branch') || git('rev-parse', '--abbrev-ref', 'HEAD');
const match = /^slice\/(\d+)-/.exec(branch);
if (!match) {
  console.log(`check-ownership: "${branch}" is not a slice branch, nothing to check.`);
  process.exit(0);
}
const owners = JSON.parse(readFileSync('OWNERS.json', 'utf8'));
const key = Object.keys(owners).find((k) => k.startsWith(`s${match[1]}-`));
if (!key) {
  console.log(`check-ownership: slice ${match[1]} has no entry in OWNERS.json, not restricted.`);
  process.exit(0);
}

const base = arg('base') || 'origin/main';
const listed = arg('files');
const files = (listed === undefined ? git('diff', '--name-only', `${base}...HEAD`) : listed)
  .split(/[\n,]/)
  .map((f) => f.trim())
  .filter(Boolean);

const foreign = files.filter((f) => !isOwned(f, owners[key]));
for (const f of foreign) {
  console.error(
    `check-ownership: ${f} is outside slice ${key}. Owned paths: ${owners[key].join(', ')}. ` +
      'A change to a frozen file goes through Staff as a separate PR to main.',
  );
}
if (foreign.length) process.exit(1);
console.log(`check-ownership: ${files.length} changed files, all owned by ${key}.`);
