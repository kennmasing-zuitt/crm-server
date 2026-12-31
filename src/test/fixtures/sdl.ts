import { readFileSync } from 'node:fs';

/** The real base SDL (directives, scalars, Query.health) for fixture schemas. */
export const BASE_SDL = readFileSync(
  new URL('../../core/graphql/base.graphql', import.meta.url),
  'utf8',
);

/** A small schema exercising every kind of rule the guard knows. */
export const FIXTURE_SDL = `${BASE_SDL}
type Note { id: ID!  text: String! }
type NotePage { items: [Note!]!  total: Int! }
extend type Query {
  open: String! @auth(requires: "public")
  anySession: String! @auth(requires: "session:any")
  full: String! @auth(requires: "session:full")
  note(id: ID!): Note! @auth(requires: "users:read") @audit(action: "users.view")
  notes: NotePage! @auth(requires: "users:read") @audit(action: "users.search")
  boom: String! @auth(requires: "session:full")
}
extend type Mutation {
  staged: String! @auth(requires: "stage:TOTP_CHALLENGE")
  limited: String! @auth(requires: "public") @limit(bucket: AUTH)
  sensitive: String! @auth(requires: "session:full") @limit(bucket: SENSITIVE)
  write(id: ID!): Note! @auth(requires: "users:manage") @audit(action: "users.update")
}
`;

const note = (id: string) => ({ id, text: 'Call back on Monday.' });
export const NOTE_ID = '64b000000000000000000001';

export const FIXTURE_RESOLVERS = {
  Query: {
    health: () => 'ok',
    open: () => 'open',
    anySession: () => 'any',
    full: () => 'full',
    note: (_: unknown, args: { id: string }) => note(args.id),
    notes: () => ({ items: [note(NOTE_ID), note('64b000000000000000000002')], total: 2 }),
    boom: () => {
      throw new Error('E11000 duplicate key error collection: crm.users index: email_1');
    },
  },
  Mutation: {
    staged: () => 'staged',
    limited: () => 'limited',
    sensitive: () => 'sensitive',
    write: (_: unknown, args: { id: string }) => note(args.id),
  },
};
