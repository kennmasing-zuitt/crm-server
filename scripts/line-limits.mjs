#!/usr/bin/env node
// File length caps (nonblank lines, comments included; a file at its cap passes).
// app source 150; tests, fixtures and test helpers 300; scripts, tooling, config and CI 500.
// Exempt: generated output, lockfiles, schema.graphql, docs (*.md). Run from the repo root.
// --json prints [{rule:'line-cap', path, count, cap}] (prove-rules reads it).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const EXEMPT = [
  /^docs\//,
  /(^|\/)generated\//,
  /package-lock\.json$/,
  /\.md$/,
  /^schema\.graphql$/,
  /\.(png|jpe?g|svg|ico|woff2?|ttf)$/,
];
const TEST = [/\.test\.ts$/, /\.spec\.ts$/, /(^|\/)tests?\//, /(^|\/)fixtures\//, /(^|\/)e2e\//];
const APP = [/^src\/.*\.(ts|vue|css)$/];

export function capFor(path) {
  if (EXEMPT.some((r) => r.test(path))) return null;
  if (TEST.some((r) => r.test(path))) return 300;
  if (APP.some((r) => r.test(path))) return 150;
  return 500;
}

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  encoding: 'utf8',
})
  .split('\n')
  .filter(Boolean);
const json = process.argv.includes('--json');
const violations = [];
let failed = 0;
for (const path of files) {
  const cap = capFor(path);
  if (cap === null) continue;
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    continue;
  }
  const count = text.split('\n').filter((l) => l.trim() !== '').length;
  if (count > cap) {
    failed += 1;
    violations.push({ rule: 'line-cap', path, count, cap });
    if (!json) {
      console.error(
        `line-limits: ${path} has ${count} nonblank lines, cap ${cap}. Split it into smaller files.`,
      );
    }
  }
}
if (json) console.log(JSON.stringify(violations));
if (failed) process.exit(1);
if (json) process.exit(0);
console.log(`line-limits: ${files.length} files checked, all within caps.`);
