import {
  buildSchema,
  getNamedType,
  type GraphQLArgument,
  type GraphQLInputType,
  isCompositeType,
  isEnumType,
  isInputObjectType,
  isListType,
  isNonNullType,
  isScalarType,
} from 'graphql';
import { Types } from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';

import { readSchema } from '../compose/graph.js';
import { type FieldRule, readRules } from '../core/graphql/rules.js';
import { UserModel } from '../mods/users/db/user.model.js';
import { PERMISSION_KEYS, ROLE_KEYS, type RoleKey, scopeLetter } from '../mods/roles/table.js';
import { makeSession, makeUser, type MadeUser } from './factories/users.js';
import { newClient, useTestApp } from './harness.js';

/**
 * LESSONS rule 8 / plan C section 4: every root field of the composed SDL x every role, called
 * directly over HTTP (the UI is not involved). Generated from `@auth` and the permission table, so
 * fields other modules add are covered without editing this file.
 *
 *   signed out          -> UNAUTHENTICATED, except `public` fields
 *   @auth(stage:X)      -> WRONG_STAGE from a FULL session unless X is FULL
 *   @auth(<key>)        -> FORBIDDEN when the table gives the role no letter for the key,
 *                          otherwise anything but FORBIDDEN / UNAUTHENTICATED
 *
 * An allowed call may still fail later (VALIDATION_ERROR, NOT_FOUND for the placeholder id, or a
 * stub not built yet): the matrix checks the gate only and never asserts on the stub code.
 */
const { app } = useTestApp();
const schema = buildSchema(readSchema());
const rules = readRules(schema, new Set<string>(PERMISSION_KEYS));
const GATE = ['FORBIDDEN', 'UNAUTHENTICATED'];

const SCALARS: Record<string, unknown> = {
  ID: '64d0000000000000000000aa',
  String: 'matrix',
  Int: 1,
  Float: 1,
  Boolean: false,
  DateTime: '2026-12-30T01:00:00.000Z',
  Date: '2026-12-30',
  Centavos: 100,
};

/** A value graphql-js accepts for `type`, so the request reaches the guard. */
function placeholder(type: GraphQLInputType): unknown {
  if (isNonNullType(type)) return placeholder(type.ofType);
  if (isListType(type)) return [placeholder(type.ofType)];
  if (isEnumType(type)) return type.getValues()[0]!.value;
  if (isScalarType(type)) return type.name in SCALARS ? SCALARS[type.name] : 'matrix';
  if (isInputObjectType(type)) {
    return Object.fromEntries(
      Object.values(type.getFields())
        .filter((f) => isNonNullType(f.type) && f.defaultValue === undefined)
        .map((f) => [f.name, placeholder(f.type)]),
    );
  }
  throw new Error(`no placeholder for ${String(type)}`);
}

const required = (arg: GraphQLArgument) =>
  isNonNullType(arg.type) && arg.defaultValue === undefined;

/** One operation calling exactly this root field, with every required argument as a variable. */
function operation(rule: FieldRule) {
  const root = rule.type === 'Query' ? schema.getQueryType()! : schema.getMutationType()!;
  const field = root.getFields()[rule.field]!;
  const args = field.args.filter(required);
  const defs = args.map((a) => `$${a.name}: ${String(a.type)}`).join(', ');
  const call = args.map((a) => `${a.name}: $${a.name}`).join(', ');
  const select = isCompositeType(getNamedType(field.type)) ? ' { __typename }' : '';
  const keyword = rule.type === 'Query' ? 'query' : 'mutation';
  return {
    doc: `${keyword}${defs ? ` (${defs})` : ''} { ${rule.field}${call ? `(${call})` : ''}${select} }`,
    vars: Object.fromEntries(args.map((a) => [a.name, placeholder(a.type)])),
  };
}

/** What the gate must answer for this role (null = let through). */
function expected(rule: FieldRule, roleKey: RoleKey | null): 'pass' | string {
  const r = rule.requires;
  if (r.kind === 'public') return 'pass';
  if (roleKey === null) return 'UNAUTHENTICATED';
  if (r.kind === 'stage') return r.stage === 'FULL' ? 'pass' : 'WRONG_STAGE';
  if (r.kind === 'permission') return scopeLetter(roleKey, r.key) ? 'pass' : 'FORBIDDEN';
  return 'pass';
}

const users = new Map<RoleKey, MadeUser>();
beforeAll(async () => {
  for (const roleKey of ROLE_KEYS) {
    users.set(
      roleKey,
      await makeUser({ roleKey, fields: roleKey.startsWith('SALES') ? { team: 'NCR' } : {} }),
    );
  }
});

/** Each call gets its own FULL session: signOut or a session-ending mutation cannot leak over. */
async function call(rule: FieldRule, roleKey: RoleKey | null) {
  const client = newClient(app());
  if (roleKey) {
    // At the user's current epoch: an earlier "sign out everywhere" call bumps it.
    const user = await UserModel.findById(users.get(roleKey)!.id)
      .select('sessionEpoch status')
      .lean();
    if (user?.status !== 'ACTIVE')
      await UserModel.updateOne({ _id: user?._id }, { status: 'ACTIVE' });
    client.cookie = (
      await makeSession(String(user?._id), { epoch: user?.sessionEpoch ?? 0 })
    ).token;
  }
  const { doc, vars } = operation(rule);
  return client.gql(doc, vars);
}

describe('the role x root field matrix', () => {
  it('covers the composed SDL and reads its rules from @auth', () => {
    expect(rules.length).toBeGreaterThan(20);
    for (const rule of rules) {
      expect(() => operation(rule), `${rule.type}.${rule.field}`).not.toThrow();
    }
  });

  it.each(['signed out' as const, ...ROLE_KEYS])('%s', async (who) => {
    const roleKey = who === 'signed out' ? null : who;
    const wrong: string[] = [];
    for (const rule of rules) {
      const res = await call(rule, roleKey);
      const want = expected(rule, roleKey);
      const got = res.code;
      const ok =
        want === 'pass' ? !GATE.includes(got ?? '') && got !== 'WRONG_STAGE' : got === want;
      if (!ok)
        wrong.push(
          `${rule.type}.${rule.field}: want ${want}, got ${got ?? 'data'} (${res.errors[0]?.message ?? ''})`,
        );
    }
    expect(wrong).toEqual([]);
  });

  it('the placeholder id is a valid ObjectId (so allowed calls get past argument parsing)', () => {
    expect(Types.ObjectId.isValid(String(SCALARS.ID))).toBe(true);
  });
});
