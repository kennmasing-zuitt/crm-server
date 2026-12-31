#!/usr/bin/env node
// PR title check (LESSONS section 2): Conventional Commits with exactly ONE scope, so a PR is one
// module's change (or one platform area's). `feat(deals): move a deal`. No scope, two scopes
// (`feat(deals,tickets)`), an unknown type or an empty subject fail.
// Usage: node scripts/check-pr-title.mjs "<title>"
import { pathToFileURL } from 'node:url';

const TYPES = ['feat', 'fix', 'test', 'docs', 'chore', 'refactor', 'perf', 'ci', 'build', 'style'];
export const TITLE = new RegExp(`^(${TYPES.join('|')})\\(([a-z0-9][a-z0-9-]*)\\)!?: \\S.{0,99}$`);

export function checkTitle(title) {
  if (TITLE.test(title)) return null;
  if (/^\w+\([^)]*[,/ ][^)]*\)/.test(title)) return 'one scope only, e.g. feat(deals): ...';
  if (/^\w+!?: /.test(title)) return 'a scope is required, e.g. fix(auth): ...';
  return `use "<type>(<scope>): <subject>" with type ${TYPES.join('|')}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const title = process.argv[2] ?? '';
  const problem = checkTitle(title);
  if (problem) {
    console.error(`check-pr-title: "${title}": ${problem}`);
    process.exit(1);
  }
  console.log(`check-pr-title: "${title}" ok`);
}
