import type { GraphQLFieldResolver } from 'graphql';

import { AppError } from '../errors/AppError.js';
import { eventFor, watchOwnEvent } from './auditEvent.js';
import type { RequestContext } from './context.js';
import type { Limiters } from './limits.js';
import type { FieldRule, Requirement } from './rules.js';

type Resolver = GraphQLFieldResolver<unknown, RequestContext>;
type RootResolvers = { Query?: Record<string, unknown>; Mutation?: Record<string, unknown> };

export interface GuardDeps {
  limiters: Limiters;
  /** Unexpected (non-AppError) failures go here; the client only sees INTERNAL_ERROR. */
  logError?: (error: unknown, ctx: RequestContext, field: string) => void;
}

const unauthenticated = () => new AppError('UNAUTHENTICATED', 'Sign in to continue.');

/** Step 2: session and stage. */
function checkSession(requires: Requirement, ctx: RequestContext): void {
  if (requires.kind === 'public') return;
  if (!ctx.session) throw unauthenticated();
  if (requires.kind === 'session:any') return;
  if (requires.kind === 'stage') {
    if (ctx.session.stage !== requires.stage) {
      throw new AppError('WRONG_STAGE', 'This step is not available at this point of sign-in.');
    }
    return;
  }
  if (ctx.session.stage !== 'FULL' || !ctx.principal) throw unauthenticated();
}

/**
 * Wraps one root resolver with every rule its field declares. The single enforcement point for
 * sign-in stage, permission, rate limits and the audit event.
 */
export function guard(rule: FieldRule, resolve: Resolver, deps: GuardDeps): Resolver {
  const name = `${rule.type}.${rule.field}`;
  return async (parent, args, ctx, info) => {
    try {
      // 1. Rate limit.
      await deps.limiters.consume(rule, ctx, args);
      // 2. Session and stage.
      checkSession(rule.requires, ctx);
      // 3. Permission.
      // Every refusal is audited (graft 7): category SECURITY, reason PERMISSION, with the field
      // and the missing key. Best effort: a failed audit write never turns FORBIDDEN into data.
      if (rule.requires.kind === 'permission' && !ctx.permissions.has(rule.requires.key)) {
        const asked = rule.audit ? eventFor(rule.audit, 'DENIED', args).targetId : undefined;
        const targetId = asked && /^[0-9a-f]{24}$/i.test(asked) ? asked : undefined;
        await ctx
          .audit({
            action: 'security.denied-permission',
            outcome: 'DENIED',
            reason: 'PERMISSION',
            category: 'SECURITY',
            targetType: targetId ? 'RECORD' : undefined,
            targetId,
            meta: { field: name, key: rule.requires.key },
          })
          .catch(() => {});
        throw new AppError('FORBIDDEN', 'You do not have access to this.');
      }
      // 4. Resolve, then audit: one row per call. A resolver that wrote the field's own action
      // itself (with meta) has written that row. Fail closed: no audit event, no result.
      if (!rule.audit) return await resolve(parent, args, ctx, info);
      const own = watchOwnEvent(ctx, rule.audit);
      const result = await resolve(parent, args, own.ctx, info);
      if (!own.written()) {
        try {
          await ctx.audit(eventFor(rule.audit, 'SUCCESS', args, result));
        } catch (error) {
          deps.logError?.(error, ctx, name);
          throw new AppError('INTERNAL_ERROR', 'Something went wrong on the server.');
        }
      }
      return result;
    } catch (error) {
      if (error instanceof AppError) {
        error.requestId = ctx.requestId;
        throw error;
      }
      deps.logError?.(error, ctx, name);
      const internal = new AppError('INTERNAL_ERROR', 'Something went wrong on the server.');
      internal.requestId = ctx.requestId;
      throw internal;
    }
  };
}

/**
 * Guards every root resolver. Throws (so the server does not boot) when a root field has no
 * resolver, or a resolver is registered for a field the schema does not have.
 */
export function guardResolvers(
  rules: readonly FieldRule[],
  resolvers: RootResolvers,
  deps: GuardDeps,
): Required<RootResolvers> {
  const guarded: Required<RootResolvers> = { Query: {}, Mutation: {} };
  const problems: string[] = [];
  for (const rule of rules) {
    const resolve = resolvers[rule.type]?.[rule.field];
    if (typeof resolve !== 'function') {
      problems.push(`${rule.type}.${rule.field} has no resolver.`);
      continue;
    }
    guarded[rule.type][rule.field] = guard(rule, resolve as Resolver, deps);
  }
  for (const type of ['Query', 'Mutation'] as const) {
    for (const field of Object.keys(resolvers[type] ?? {})) {
      if (!rules.some((r) => r.type === type && r.field === field)) {
        problems.push(`${type}.${field} has a resolver but is not in the schema.`);
      }
    }
  }
  if (problems.length)
    throw new Error(`Resolvers do not match the schema:\n  ${problems.join('\n  ')}`);
  return guarded;
}
