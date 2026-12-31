# crm-server

CRM: GraphQL API (Express 5, Apollo Server, TypeScript, MongoDB with Mongoose). Slice 0
implements the platform (password + TOTP, eight roles, account management, audit, timeline,
search composition and demo identities) and freezes the feature contracts. Feature modules
(contacts, companies, deals, activities, mail, segments, campaigns, tickets, analytics, AI)
currently provide SDL, models, ports and stubs, not working product flows.
See [architecture as built](docs/architecture.md) for boundaries and unresolved contracts.

```bash
nvm use && npm ci && npm run -s verify
```

## Run

Needs Node >=22.18 and MongoDB 8 as a replica set: transactions and unique indexes carry rules.

```bash
cp .env.example .env          # fill in; TOTP_ENC_KEY is required (the file says how to generate it)
npm run seed -- --bootstrap   # first Super Admin from BOOTSTRAP_ADMIN_EMAIL; prints a temporary password once
npm run seed                  # one demo account per role, <role-slug>@crm.local (never in production)
npm run dev                   # http://localhost:4000/graphql
```

Demo accounts share `SEED_DEMO_PASSWORD`. Each TOTP secret is derived from the root `SEED_TOTP_ROOT` and the
email (`src/shared/seed/demo.ts`); the otpauth URIs are appended to `SEED_SECRETS_FILE` (mode 600,
default `.seed-secrets.txt`, gitignored), never printed.

Every request to `/graphql` is a POST with the header `x-crm-client: web`. Set `CLIENT_DIST` to
the built client folder to serve it from the same origin.

## Scripts

| Script                                                        | What                                                                                                                                                                              |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run verify`                                              | line caps, Prettier, typecheck, ESLint, module boundaries, tests, build (what CI runs)                                                                                            |
| `npm test`                                                    | vitest against a real replica set; `TEST_MONGO_URI` picks it (default `mongodb://127.0.0.1:27017/crm_test?replicaSet=rs0`); each file uses a fresh `<db>_<pid>_<random>` database |
| `npm run gen`                                                 | composes `schema.graphql` and the resolver types (gitignored)                                                                                                                     |
| `npm run seed`                                                | demo data; `-- --bootstrap` for the first Super Admin only                                                                                                                        |
| `npm run account:super-admin -- <email> "<Given>" "<Family>"` | another Super Admin, temporary password printed once                                                                                                                              |
| `npm run e2e:server`                                          | drop + seed `crm_e2e`, serve on 4204 for the client's e2e run                                                                                                                     |
| `npm run ownership`                                           | slice path ownership (`OWNERS.json`)                                                                                                                                              |
| `scripts/live.sh build\|seed\|start`                          | live run on the tailnet                                                                                                                                                           |

## Layout

| Path               | What                                                                                                                                |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `src/mods/<area>/` | One folder per module: `<area>.graphql`, `<area>.port.ts`, `index.ts`, `resolvers/`, `service/`, `db/`, `dto/`, `seed.ts`, `tests/` |
| `src/mods/roles/`  | the role/scope table (`table.ts`) and rank/permission helpers                                                                       |
| `src/core/`        | env, database, errors, scalars, the guard                                                                                           |
| `src/shared/`      | crypto (password, secret box, TOTP), validation fields, Manila time, person names                                                   |
| `src/compose/`     | composition root: SDL + module resolvers -> guarded resolvers + request context                                                     |
| `src/seed/`        | seed runner and demo identities                                                                                                     |
| `src/test/`        | test harness and factories                                                                                                          |

## Rules that are enforced, not just written

- **The contract is generated.** `schema.graphql` is composed from `src/core/graphql/base.graphql`
  and every `src/mods/<area>/<area>.graphql` by `npm run gen`. Edit the per-module file.
- **Every root field declares its rule in the SDL**: `@auth(requires: ...)`, and `@audit`,
  `@limit` where needed. One guard (`src/core/graphql/guard.ts`) wraps every root resolver. The
  server does not boot when a root field has no `@auth` or no resolver.
- **Permissions, never roles.** Code checks permission keys; role logic lives only in
  `src/mods/roles` (ESLint).
- **No field resolvers.** A root resolver returns the complete DTO.
- **Modules talk through ports.** Allowed imports between modules are the `ALLOWED` table in
  `.dependency-cruiser.cjs` (`npm run boundaries`).
- **Slices own paths.** `OWNERS.json` + `npm run ownership` refuse unknown branch shapes and
  `w4/<key>` changes outside that key. `main`, `s0/*`, `staff/*` are unrestricted.
  `node scripts/check-ownership.mjs --coverage` checks ownership/frozen paths separately.
- File length caps: `npm run lines`.
