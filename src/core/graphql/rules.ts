import {
  buildSchema,
  type ConstDirectiveNode,
  type GraphQLField,
  type GraphQLSchema,
  Kind,
} from 'graphql';

import type { SessionStage } from './context.js';

export type RootType = 'Query' | 'Mutation';
export type LimitBucket = 'AUTH' | 'SENSITIVE' | 'SEARCH' | 'AI';
const STAGES: readonly string[] = ['PASSWORD_CHANGE', 'TOTP_ENROLMENT', 'TOTP_CHALLENGE', 'FULL'];

export type Requirement =
  | { kind: 'public' }
  | { kind: 'stage'; stage: SessionStage }
  | { kind: 'session:any' }
  | { kind: 'session:full' }
  | { kind: 'permission'; key: string };

/** The rules one root field carries in the SDL (@auth, @audit, @limit). */
export interface FieldRule {
  type: RootType;
  field: string;
  requires: Requirement;
  audit: string | null;
  limit: LimitBucket | null;
}

function directive(field: GraphQLField<unknown, unknown>, name: string) {
  return field.astNode?.directives?.find((d) => d.name.value === name);
}

function argument(node: ConstDirectiveNode | undefined, name: string): string | boolean | null {
  const value = node?.arguments?.find((a) => a.name.value === name)?.value;
  if (!value) return null;
  if (value.kind === Kind.STRING || value.kind === Kind.ENUM) return value.value;
  if (value.kind === Kind.BOOLEAN) return value.value;
  return null;
}

function requirement(raw: string, where: string, known: ReadonlySet<string>): Requirement {
  if (raw === 'public' || raw === 'session:any' || raw === 'session:full') return { kind: raw };
  if (raw.startsWith('stage:')) {
    const stage = raw.slice('stage:'.length);
    if (STAGES.includes(stage)) return { kind: 'stage', stage: stage as SessionStage };
    throw new Error(`${where}: @auth(requires: "${raw}") names an unknown session stage.`);
  }
  if (known.has(raw)) return { kind: 'permission', key: raw };
  throw new Error(
    `${where}: @auth(requires: "${raw}") is not a permission key in src/mods/roles/permissions.ts.`,
  );
}

/**
 * Reads the rule of every root field. Throws (so the server does not boot) when a field has no
 * @auth or names an unknown stage or permission key.
 */
export function readRules(
  schema: GraphQLSchema,
  knownPermissions: ReadonlySet<string>,
): FieldRule[] {
  const rules: FieldRule[] = [];
  const problems: string[] = [];
  const roots = [
    ['Query', schema.getQueryType()],
    ['Mutation', schema.getMutationType()],
    ['Subscription', schema.getSubscriptionType()],
  ] as const;
  for (const [type, object] of roots) {
    if (!object) continue;
    for (const field of Object.values(object.getFields())) {
      const where = `${type}.${field.name}`;
      const auth = directive(field, 'auth');
      const requires = argument(auth, 'requires');
      if (type === 'Subscription' || typeof requires !== 'string') {
        problems.push(`${where} has no @auth directive. Every root field must declare its rule.`);
        continue;
      }
      try {
        rules.push({
          type,
          field: field.name,
          requires: requirement(requires, where, knownPermissions),
          audit: (argument(directive(field, 'audit'), 'action') as string | null) ?? null,
          limit: (argument(directive(field, 'limit'), 'bucket') as LimitBucket | null) ?? null,
        });
      } catch (error) {
        problems.push((error as Error).message);
      }
    }
  }
  if (problems.length) throw new Error(`Schema rules are incomplete:\n  ${problems.join('\n  ')}`);
  return rules;
}

export const rulesFromSdl = (sdl: string, knownPermissions: ReadonlySet<string>) =>
  readRules(buildSchema(sdl), knownPermissions);
