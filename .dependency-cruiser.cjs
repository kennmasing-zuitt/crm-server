/** dependency-cruiser: module boundaries (rules as code, project-delivery M1). */
// Allowed imports between modules (architecture plan section 1). A module may import another
// module only when it is listed here, and then only its index.ts or <area>.port.ts. The graph is
// acyclic; a new edge is a reviewed one-line change to this table.
// Complete in slice 0 (plan C section 1 "Boundaries"); Staff-owned after the freeze.
const ALLOWED = {
  roles: [],
  users: ['roles'],
  audit: ['roles'],
  auth: ['roles', 'users'],
  timeline: ['roles'],
  search: ['roles'],
  contacts: ['roles', 'users', 'companies'],
  companies: ['roles', 'users'],
  deals: ['roles', 'users', 'contacts', 'companies'],
  activities: ['roles', 'users', 'deals', 'tickets'],
  mail: ['roles'],
  // users: Segment.owner is a UserRef (DECISIONS 16) through usersPort.refsOf (DECISIONS 19).
  segments: ['roles', 'contacts', 'users'],
  campaigns: ['roles', 'segments', 'contacts', 'mail'],
  tickets: ['roles', 'users', 'contacts', 'companies', 'mail'],
  analytics: ['roles', 'deals', 'tickets', 'activities'],
  ai: ['roles', 'activities', 'tickets'],
};
const PUBLIC_ENTRY = '^src/mods/[^/]+/(index|[a-z0-9-]+\\.port)\\.ts$';

const allowList = Object.entries(ALLOWED).map(([mod, deps]) => ({
  name: `mod-${mod}-allowed-imports`,
  comment:
    `Module "${mod}" may import only: ${deps.join(', ') || 'no other module'}. ` +
    'To use another module, add the edge to ALLOWED in .dependency-cruiser.cjs (a Staff change) ' +
    'and call its port. No module imports audit to write (use ctx.audit) and none imports auth.',
  severity: 'error',
  from: { path: `^src/mods/${mod}/` },
  to: { path: '^src/mods/[^/]+/', pathNot: `^src/mods/(${[mod, ...deps].join('|')})/` },
}));

module.exports = {
  forbidden: [
    ...allowList,
    {
      name: 'unlisted-module',
      comment:
        'Every folder under src/mods needs a row in ALLOWED in .dependency-cruiser.cjs, even an empty one.',
      severity: 'error',
      from: {
        path: '^src/mods/([^/]+)/',
        pathNot: `^src/mods/(${Object.keys(ALLOWED).join('|')})/`,
      },
      to: { path: '^src/mods/[^/]+/', pathNot: '^src/mods/$1/' },
    },
    {
      name: 'cross-module-through-entry-only',
      comment:
        'Import another module through its index.ts (or its <area>.port.ts for types), never its internals.',
      severity: 'error',
      from: { path: '^src/mods/([^/]+)/' },
      to: { path: '^src/mods/[^/]+/', pathNot: ['^src/mods/$1/', PUBLIC_ENTRY] },
    },
    {
      name: 'app-imports-module-entry-only',
      comment:
        'The composition root, the seed runner and app.ts reach a module through its index.ts or <area>.port.ts only. (src/test is exempt: factories insert through the models.)',
      severity: 'error',
      from: { path: '^src/', pathNot: ['^src/mods/', '^src/test/'] },
      to: { path: '^src/mods/[^/]+/', pathNot: PUBLIC_ENTRY },
    },
    {
      name: 'no-cross-module-db',
      comment:
        "A module may not reach into another module's db/ (models, repositories). Call that module's service export from its index.ts instead.",
      severity: 'error',
      // Folder names under src/mods are checked by scripts/check-mod-names.mjs (lowercase letters,
      // digits, hyphens), so $1 is safe to use inside a regular expression.
      from: { path: '^src/mods/([^/]+)/' },
      to: { path: '^src/mods/[^/]+/db/', pathNot: '^src/mods/$1/' },
    },
    {
      name: 'registry-imports-module-index-only',
      comment:
        "The module registry (src/mods/index.ts) may import only each module's public entry, ./<area>/index.js. Import the module's index.ts, not its db/ or internals.",
      severity: 'error',
      from: { path: '^src/mods/index\\.ts$' },
      to: { path: '^src/mods/', pathNot: '^src/mods/[^/]+/index\\.ts$' },
    },
    {
      name: 'core-and-shared-never-import-mods',
      comment:
        'core/ and shared/ are plumbing used by every module; they must not depend on a module. Move the code into the module, or pass it in through the module registry (src/mods/index.ts).',
      severity: 'error',
      from: { path: '^src/(core|shared)/' },
      to: { path: '^src/mods/' },
    },
    {
      name: 'outside-src-never-imports-mods',
      comment:
        'Code outside src/ (tools, scripts, config) must not import a module. Reach it through the HTTP API, or move the code into src/.',
      severity: 'error',
      from: { pathNot: '^src/' },
      to: { path: '^src/mods/' },
    },
    {
      name: 'no-circular',
      comment: 'Circular imports make module order fragile. Extract the shared part.',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    // Test files and files outside src/ are cruised too; only build output and typings are not.
    exclude: { path: '(^|/)(node_modules|dist|coverage)/|\\.d\\.ts$' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: { extensions: ['.ts', '.tsx', '.js', '.vue', '.json'] },
  },
};
