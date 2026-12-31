import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const ENV_MESSAGE =
  'Do not read process.env here. Add the variable to src/core/config/env.ts and import `env` from there.';
const ROLE_MESSAGE =
  "Check a permission, never a role: use requirePermission('<resource>:<action>'). Role logic lives only in src/mods/roles.";
const IMPORT_MESSAGE =
  "Use a literal module path, import('./x.js'). A computed path hides the dependency from the boundary check.";

const GLOBAL_OBJECTS = '/^(globalThis|global)$/';
const ROLE_NAMES = '/^(role|roles|roleName|roleKind|isAdmin)$/';

const importSelectors = [
  { selector: "ImportExpression:not([source.type='Literal'])", message: IMPORT_MESSAGE },
];
// Every way to reach process.env: member access, bracket access, destructuring, aliasing `process`,
// and going through globalThis. (`node:process` is covered by no-restricted-imports below.)
const envSelectors = [
  "MemberExpression[object.name='process'][property.name='env']",
  "MemberExpression[object.name='process'][property.value='env']",
  "MemberExpression[object.name='process'][computed=true][property.type!='Literal']",
  ":not(MemberExpression, Property[key.name='process'], TSPropertySignature, TSMethodSignature, PropertyDefinition, MethodDefinition) > Identifier[name='process']",
  `MemberExpression[object.name=${GLOBAL_OBJECTS}][property.name='process']`,
  `MemberExpression[object.name=${GLOBAL_OBJECTS}][property.value='process']`,
  `VariableDeclarator[init.name=${GLOBAL_OBJECTS}] > ObjectPattern > Property[key.name='process']`,
].map((selector) => ({ selector, message: ENV_MESSAGE }));
// Role checks: a.role, a['role'], a?.role, and { role } destructuring.
const roleSelectors = [
  `MemberExpression[property.name=${ROLE_NAMES}]`,
  `MemberExpression[property.value=${ROLE_NAMES}]`,
  `MemberExpression[property.quasis.0.value.cooked=${ROLE_NAMES}]`,
  `ObjectPattern > Property[key.name=${ROLE_NAMES}]`,
  `ObjectPattern > Property[key.value=${ROLE_NAMES}]`,
].map((selector) => ({ selector, message: ROLE_MESSAGE }));

const syntax = (...groups) => ['error', ...groups.flat()];

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'src/generated'] },
  // AGENTS.md: never disable a rule inline. Inline directives are ignored, not honoured.
  { linterOptions: { noInlineConfig: true } },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: globals.node },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'process', message: ENV_MESSAGE },
            { name: 'node:process', message: ENV_MESSAGE },
          ],
        },
      ],
      'no-restricted-syntax': syntax(importSelectors, envSelectors, roleSelectors),
    },
  },
  // The one file that reads the environment, named exactly (not its whole folder).
  {
    files: ['src/core/config/env.ts'],
    rules: {
      'no-restricted-imports': 'off',
      'no-restricted-syntax': syntax(importSelectors, roleSelectors),
    },
  },
  // The test runner config picks the test database (TEST_MONGO_URI) before any app code runs.
  {
    files: ['vitest.config.ts'],
    rules: { 'no-restricted-syntax': syntax(importSelectors, roleSelectors) },
  },
  // The contract exporter loads three data-only source files (table.ts, codes.ts, kinds.ts) by
  // path: they are data, not a code dependency of the script, so the computed import is allowed
  // here and nowhere else.
  {
    files: ['scripts/export-contract.mjs'],
    rules: { 'no-restricted-syntax': syntax(envSelectors, roleSelectors) },
  },
  // Role logic lives here; the env rule stays on.
  {
    files: ['src/mods/roles/**'],
    rules: { 'no-restricted-syntax': syntax(importSelectors, envSelectors) },
  },
);
