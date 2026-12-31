import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Every custom rule below is proven by scripts/prove-rules.mjs: it plants one violation per rule
// in a temporary copy of the checkout and expects the rule's message (LESSONS rule 24).
const ENV_MESSAGE =
  'Do not read process.env here. Add the variable to src/core/config/env.ts and import `env` from there.';
const ROLE_MESSAGE =
  "Check a permission, never a role: use requirePermission('<resource>:<action>'). Role logic lives only in src/mods/roles.";
const ROLE_LITERAL_MESSAGE =
  'Role names appear only in src/mods/roles (LESSONS rule 11). Ask rolesPort (holds, teamRoles, agentRoles, canManage) instead.';
const IMPORT_MESSAGE =
  "Use a literal module path, import('./x.js'). A computed path hides the dependency from the boundary check.";
const DATE_MESSAGE =
  'A UTC date is not a business date: use src/shared/time (manilaDate, business.ts), never .slice(0, 10) or toISOString().split (LESSONS rule 17).';
const STUB_MESSAGE =
  "Tests never assert 'NOT_IMPLEMENTED' (LESSONS rule 16): assert the real behaviour, or 'not FORBIDDEN' in the matrix.";
const SERIALIZED_MESSAGE =
  'Negative assertions name the field; never not.toContain/not.toMatch on JSON.stringify(...) (LESSONS rule 19).';

const GLOBAL_OBJECTS = '/^(globalThis|global)$/';
const ROLE_NAMES = '/^(role|roles|roleName|roleKind|isAdmin)$/';
const ROLE_KEYS =
  '/^(SUPER_ADMIN|REGULAR_ADMIN|SUPPORT_ADMIN|SALES_MANAGER|SALES_REP|MARKETING|SUPPORT_AGENT|VIEWER)$/';

const sel = (message, ...selectors) => selectors.map((selector) => ({ selector, message }));

const importSelectors = sel(IMPORT_MESSAGE, "ImportExpression:not([source.type='Literal'])");
// Every way to reach process.env: member access, bracket access, destructuring, aliasing `process`,
// and going through globalThis. (`node:process` is covered by no-restricted-imports below.)
const envSelectors = sel(
  ENV_MESSAGE,
  "MemberExpression[object.name='process'][property.name='env']",
  "MemberExpression[object.name='process'][property.value='env']",
  "MemberExpression[object.name='process'][computed=true][property.type!='Literal']",
  ":not(MemberExpression, Property[key.name='process'], TSPropertySignature, TSMethodSignature, PropertyDefinition, MethodDefinition) > Identifier[name='process']",
  `MemberExpression[object.name=${GLOBAL_OBJECTS}][property.name='process']`,
  `MemberExpression[object.name=${GLOBAL_OBJECTS}][property.value='process']`,
  `VariableDeclarator[init.name=${GLOBAL_OBJECTS}] > ObjectPattern > Property[key.name='process']`,
);
// Role checks: a.role, a['role'], a?.role, { role } destructuring, and role key literals.
const roleSelectors = [
  ...sel(
    ROLE_MESSAGE,
    `MemberExpression[property.name=${ROLE_NAMES}]`,
    `MemberExpression[property.value=${ROLE_NAMES}]`,
    `MemberExpression[property.quasis.0.value.cooked=${ROLE_NAMES}]`,
    `ObjectPattern > Property[key.name=${ROLE_NAMES}]`,
    `ObjectPattern > Property[key.value=${ROLE_NAMES}]`,
  ),
  ...sel(
    ROLE_LITERAL_MESSAGE,
    `Literal[value=${ROLE_KEYS}]`,
    `TemplateElement[value.cooked=${ROLE_KEYS}]`,
  ),
];
const dateSelectors = sel(
  DATE_MESSAGE,
  "CallExpression[callee.property.name='slice'][arguments.0.value=0][arguments.1.value=10]",
  "CallExpression[callee.property.name='split'][callee.object.callee.property.name='toISOString']",
);
const testSelectors = [
  ...sel(STUB_MESSAGE, "Literal[value='NOT_IMPLEMENTED']"),
  ...sel(
    SERIALIZED_MESSAGE,
    "CallExpression[callee.property.name=/^(toContain|toMatch)$/][callee.object.property.name='not'][callee.object.object.arguments.0.callee.object.name='JSON'][callee.object.object.arguments.0.callee.property.name='stringify']",
  ),
];

const syntax = (...groups) => ['error', ...groups.flat()];
const TESTS = ['src/**/*.test.ts', 'src/**/tests/**', 'src/test/**'];
const SEED = ['src/seed/**', 'src/mods/*/seed.ts', 'src/mods/*/seed/**', 'src/shared/seed/**'];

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
      'no-restricted-syntax': syntax(importSelectors, envSelectors, roleSelectors, dateSelectors),
      // Server output goes through src/core/log/logger.ts, which redacts (graft 2).
      'no-console': 'error',
    },
  },
  // Role logic lives here; the env and date rules stay on.
  {
    files: ['src/mods/roles/**'],
    rules: { 'no-restricted-syntax': syntax(importSelectors, envSelectors, dateSelectors) },
  },
  // Seeds name the roles of the demo accounts (data, not checks).
  {
    files: SEED,
    rules: { 'no-restricted-syntax': syntax(importSelectors, envSelectors, dateSelectors) },
  },
  // Tests sign in as roles; they never assert a stub and never regex a whole response.
  {
    files: TESTS,
    rules: {
      'no-restricted-syntax': syntax(importSelectors, envSelectors, dateSelectors, testSelectors),
    },
  },
  // The Manila time helpers are the one place that cuts ISO strings.
  {
    files: ['src/shared/time/**'],
    rules: { 'no-restricted-syntax': syntax(importSelectors, envSelectors, roleSelectors) },
  },
  // The one file that reads the environment, named exactly (not its whole folder).
  {
    files: ['src/core/config/env.ts'],
    rules: {
      'no-restricted-imports': 'off',
      'no-restricted-syntax': syntax(importSelectors, roleSelectors, dateSelectors),
    },
  },
  // Command-line entry points print to the terminal.
  {
    files: ['src/core/log/logger.ts', 'src/server.ts', 'src/seed/**'],
    rules: { 'no-console': 'off' },
  },
  // Test runner config and setup pick the test database and clock before any app code runs.
  {
    files: ['vitest.config.ts', 'src/test/setup/**'],
    rules: { 'no-restricted-syntax': syntax(importSelectors, testSelectors) },
  },
  // Tools outside the app: they read their own environment and print; they plant violations as
  // strings for prove-rules. The contract exporter loads three data-only files by path.
  {
    files: ['scripts/**', '*.config.*', 'codegen.ts'],
    rules: { 'no-restricted-syntax': syntax(importSelectors), 'no-console': 'off' },
  },
  {
    files: ['scripts/export-contract.mjs', 'scripts/prove-rules.mjs'],
    rules: { 'no-restricted-syntax': 'off' },
  },
);
