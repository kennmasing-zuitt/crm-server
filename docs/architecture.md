# CRM architecture as built — slice 0

Design authority: [SYNTHESIS](../../../arch/SYNTHESIS.md) and
[DECISIONS](../../../DECISIONS.md) in the surrounding crm-work workspace.
These workspace links are not shipped with a standalone repository clone.

## Runtime and contracts

Express 5 hosts Apollo GraphQL over MongoDB replica-set transactions. TypeScript ESM builds
to dist. Node >=22.18 is required for the toolchain, including native type stripping used by
contract generation. `npm run gen` composes per-module SDL and generates resolver types plus
committed contract JSON (permissions, error codes, timeline kinds). Generated schema/types
are ignored; callers consume the committed contract files, not hand-maintained copies.

The composition root registers 16 modules. Roles, users, auth, audit, timeline and search
implement platform behavior. The other ten modules expose frozen SDL, models, ports, no-op
seeds and stub resolvers; passing platform tests does not establish working CRM feature flows.
Module-to-module imports go through entry-point ports and the dependency allow-list. Core and
shared never import modules. Root resolvers return complete DTOs; field resolvers are forbidden.

## Identity and access

`src/mods/roles/table.ts` is the one role/permission/scope table. Guards enforce root `@auth`
and resolver coverage at boot. Repository helpers apply ALL/TEAM/OWN filters; inaccessible
single records return NOT_FOUND with DENIED/SCOPE audit. DENIED/PERMISSION and DENIED/RANK
also use SECURITY audit events. Audit reads are **Super Admin only**: Support Admin audit
access from the original scaffold was intentionally removed.

A root field with `@audit` leaves exactly one audit row per successful call. The guard writes
it from the arguments and result, unless the service already wrote that action itself with
meta (users.update, change-role, set-status, reset-totp); then the service's row is the one.

Passwords plus TOTP cover enrolment/challenge and replay protection. Sessions have configurable
idle expiry (default 480 minutes), absolute 12-hour expiry and revocation hooks. Security settings
bound idle and lockout choices. Rank checks prevent Regular Admin acting on peers; self and
last-active-Super-Admin restrictions are separate. Fresh TOTP step-up protects administrative
creation/promotion, another admin's 2FA reset and security-setting changes.

The HTTP boundary requires the client header and JSON content type, checks Origin and
Sec-Fetch-Site when present, rejects batching, and applies root/alias/depth limits and per-call
rate limits. Introspection is development-only. Body errors do not log submitted bodies;
variable-coercion errors are masked and the shared logger redacts error metadata.

## Cross-module services

`core/ports.ts` and `core/providers.ts` define record, search, timeline and session contracts.
Composition wires record access for CONTACT/COMPANY/DEAL/ACTIVITY/TICKET; search for
CONTACT/COMPANY/DEAL/TICKET; timeline hooks for deals, tickets, contacts, companies; and
session cleanup to `aiPort.forget`. Every feature module implements its port (wave 4).
CAMPAIGN has no record provider and therefore is not readable through ctx.records.

Timeline writes require the caller's transaction, insert append-only entries and execute hooks
in that transaction. Reads check record access first. Search fans out through provider scopes.
`/ai/key` and `/ai/key/clear` are mounted behind the HTTP guards with a 4 KB body limit
(`aiKeyRoutes`): the router checks the session (ai:use, FULL) and keeps the visitor's key in this
process's memory only, per session. `POST /csat/:token` (public survey) takes the same CSRF guard
and its own per-IP limit. No real email is sent: mail goes to the stub outbox.

Money uses integer centavos. Manila calendar-date helpers and business-minute arithmetic use
Mon–Fri 09:00–18:00, excluding the checked-in 2026–2027 holiday list. Demo seed identities derive
stable ids and TOTP secrets from SEED_TOTP_ROOT; secrets go to a mode-600 ignored file. Module
seeds execute in registry order, then each module's `afterSeed` hook in the same order
(`src/seed/seeds.ts`): segments store their counts there, once the tickets seed's activity is in.

## Verification and ownership

Local verify runs line caps, format, typecheck, warning-free lint, dependency boundaries, tests,
then build. Ownership coverage is a separate command. CI additionally declares shifted-clock,
built-server health, planted static-rule violations, secret-scanner proof and PR-title checks.
Declaring these jobs is not evidence of a hosted run. The role/root matrix checks guard policy,
not every feature service's business behavior. Tests create isolated random-suffix databases.

`w4/<key>` is restricted by OWNERS.json; unknown keys and branch shapes fail closed. Platform
modules and frozen contracts remain Staff-owned. `main`, `s0/*`, `staff/*` are unrestricted.

## Unresolved contracts — do not infer product decisions

- SEGMENT_CREATED names subject SEGMENT, absent from both GraphQL and core RecordType. Staff
  must decide whether to add the type/provider or remove the kind; no segment event is usable yet.
- Contact SDL has masked fields, but roles/table.ts has no contact field-rule export. DECISIONS 13
  requires masking for Support Admin and Viewer; contacts implementation and shared rule API
  remain outstanding, not permission-equivalent substitutes.
- Ticket reference allocation (`src/shared/refs`, counter model and buildRef for TCK) is absent.
  Plan C and the ticket model already specify TCK-YY-NNNNNNN-C (Luhn check digit in the model
  comment); the missing allocator API, atomic allocation and transaction integration need closure.
- Record owners use AccountOption, exposing roleKey/team as well as id/name. This is the current
  contract, not an approval of a narrower UserRef. Staff retains that visibility decision.

See crm-work/reports/s0-platform.md for exact executed checks, limitations and outstanding requests.
