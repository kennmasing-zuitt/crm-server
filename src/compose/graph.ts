import { readFileSync } from 'node:fs';

import type { RequestContext } from '../core/graphql/context.js';
import { guardResolvers } from '../core/graphql/guard.js';
import { createLimiters, type LimitConfig, type Limiters } from '../core/graphql/limits.js';
import { rulesFromSdl } from '../core/graphql/rules.js';
import { scalarResolvers } from '../core/graphql/scalars.js';
import { logger } from '../core/log/logger.js';
import type { AppModule } from '../core/module.js';
import type { SessionHook } from '../core/providers.js';
import { type AuditPort, auditPort } from '../mods/audit/index.js';
import { authPort } from '../mods/auth/index.js';
import { usersPort } from '../mods/users/index.js';
import { modules as registry } from '../mods/index.js';
import { PERMISSION_KEYS } from '../mods/roles/index.js';
import { contextBuilder, type ContextDeps } from './context.js';
import { customerTimelineFor } from './recordAccess.js';
import { timelineHooks as defaultTimelineHooks } from './timelineHooks.js';
import { sessionHooks } from './sessionHooks.js';

export interface GraphOptions {
  /** Default: the composed schema.graphql at the package root. Tests pass fixture SDL. */
  typeDefs?: string;
  /** Default: the module registry. */
  modules?: readonly AppModule[];
  limits?: Partial<LimitConfig>;
  /** Default: the audit module. Tests pass a failing sink to prove the guard fails closed. */
  audit?: Pick<AuditPort, 'insert'>;
  logError?: (error: unknown, ctx: RequestContext, field: string) => void;
  /** Default: the frozen registries in src/compose. Tests pass fakes. */
  records?: ContextDeps['records'];
  search?: ContextDeps['search'];
  timelineHooks?: ContextDeps['timelineHooks'];
  sessionHooks?: readonly SessionHook[];
}

// Schema-first: schema.graphql at the package root is the contract (built by `npm run gen`).
// The relative path is the same from src/ and from dist/.
export const readSchema = () =>
  readFileSync(new URL('../../schema.graphql', import.meta.url), 'utf8');

const baseModule: AppModule = {
  name: 'core',
  permissions: [],
  resolvers: { Query: { health: () => 'ok' } },
};

type Root = Record<string, unknown>;

// The only field resolvers: a field one module adds to another module's type with `extend type`.
// They run unguarded, so each checks its own permission key. A new entry is a reviewed change.
const FIELD_RESOLVERS: Record<string, readonly string[]> = {};

function fieldResolvers(modules: readonly AppModule[]) {
  const out: Record<string, Root> = {};
  for (const mod of modules) {
    for (const [type, fields] of Object.entries(FIELD_RESOLVERS)) {
      const found = mod.resolvers[type] as Root | undefined;
      if (!found) continue;
      const extra = Object.keys(found).filter((field) => !fields.includes(field));
      if (extra.length) throw new Error(`${type}.${extra[0]} is not a listed field resolver.`);
      out[type] = { ...out[type], ...found };
    }
  }
  return out;
}

/** One resolver map from every module; two modules registering the same field is a boot error. */
function mergeRoots(modules: readonly AppModule[]) {
  const merged: { Query: Root; Mutation: Root } = { Query: {}, Mutation: {} };
  for (const mod of modules) {
    for (const type of Object.keys(mod.resolvers)) {
      if (type in FIELD_RESOLVERS) continue;
      if (type !== 'Query' && type !== 'Mutation') {
        throw new Error(
          `Module "${mod.name}" registers resolvers for type ${type}. Only root fields have ` +
            'resolvers: a root resolver returns the complete DTO.',
        );
      }
      for (const [field, resolver] of Object.entries(mod.resolvers[type] as Root)) {
        if (field in merged[type]) {
          throw new Error(`${type}.${field} is registered twice (second time by "${mod.name}").`);
        }
        merged[type][field] = resolver;
      }
    }
  }
  return merged;
}

/**
 * The composition root: SDL + module resolvers -> guarded resolvers and the context builder.
 * Throws when a root field lacks @auth or a resolver, so a forgotten rule stops the boot.
 */
export function composeGraph(options: GraphOptions = {}) {
  const typeDefs = options.typeDefs ?? readSchema();
  const limiters: Limiters = createLimiters(options.limits);
  const rules = rulesFromSdl(typeDefs, new Set<string>(PERMISSION_KEYS));
  const modules = [baseModule, ...(options.modules ?? registry)];
  const guarded = guardResolvers(rules, mergeRoots(modules), {
    limiters,
    logError:
      options.logError ??
      ((error, ctx, field) =>
        logger.error('resolver failed', { requestId: ctx.requestId, field, error })),
  });
  const resolvers = {
    ...scalarResolvers,
    ...fieldResolvers(modules),
    Query: guarded.Query,
    ...(Object.keys(guarded.Mutation).length ? { Mutation: guarded.Mutation } : {}),
  };
  authPort.useSessionHooks(options.sessionHooks ?? sessionHooks);
  usersPort.useLockoutPolicy(authPort.lockoutPolicy);
  const context = contextBuilder({
    auth: authPort,
    audit: options.audit ?? auditPort,
    records: options.records,
    search: options.search,
    timelineHooks: options.timelineHooks,
  });
  // The same system writer ctx.customerTimeline holds, for public routes that have no context.
  const customerTimeline = customerTimelineFor(options.timelineHooks ?? defaultTimelineHooks);
  return { typeDefs, resolvers, context, limiters, rules, customerTimeline };
}
