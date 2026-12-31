import type {
  AuditCategory,
  AuditInput,
  AuditOutcome,
  AuditTargetType,
  RequestContext,
} from './context.js';

const BY_MODULE: Record<string, { category: AuditCategory; targetType?: AuditTargetType }> = {
  auth: { category: 'AUTH' },
  users: { category: 'ACCOUNT', targetType: 'USER' },
  security: { category: 'SECURITY' },
};

export const MAX_TARGET_IDS = 50;

/** Category and target type implied by the module part of '<module>.<verb>'. */
export function auditDefaults(action: string) {
  const found = BY_MODULE[action.split('.')[0] ?? ''];
  if (!found) throw new Error(`Audit action "${action}" does not start with a known module.`);
  return found;
}

type Bag = Record<string, unknown>;
const bag = (value: unknown): Bag =>
  typeof value === 'object' && value !== null ? (value as Bag) : {};
const id = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

/**
 * The event the guard writes for a field with @audit, from the call's arguments and result:
 * targetId = result.id ?? result.account.id ?? args.id; a list result (an array, or a page with
 * `items`) stores up to 50 ids in targetIds and the count in meta.
 */
export function eventFor(
  action: string,
  outcome: AuditOutcome,
  rawArgs: unknown,
  rawResult?: unknown,
): AuditInput {
  const args = bag(rawArgs);
  const result = bag(rawResult);
  const event: AuditInput = { action, outcome };

  const list = Array.isArray(rawResult) ? rawResult : result.items;
  if (Array.isArray(list)) {
    const ids = list.map((row) => id(bag(row).id)).filter((v) => v !== undefined);
    event.targetIds = ids.slice(0, MAX_TARGET_IDS);
    event.meta = { count: ids.length };
  } else {
    event.targetId = id(result.id) ?? id(bag(result.account).id) ?? id(args.id);
  }
  return event;
}

/**
 * The context a resolver of an @audit field runs with: the same request, but it notes whether
 * the resolver wrote the field's own action with outcome SUCCESS itself (a service does that to
 * add meta, e.g. users.set-status with the new status). The guard then writes nothing, so each
 * call leaves exactly one row. Every other event passes through unchanged.
 */
export function watchOwnEvent(ctx: RequestContext, action: string) {
  let written = false;
  const scoped: RequestContext = Object.create(ctx) as RequestContext;
  scoped.audit = async (event) => {
    await ctx.audit(event);
    if (event.action === action && event.outcome === 'SUCCESS') written = true;
  };
  return { ctx: scoped, written: () => written };
}
