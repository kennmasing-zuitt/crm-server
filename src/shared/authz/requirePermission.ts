import { AppError } from '../../core/errors/AppError.js';
import type { Principal, RequestContext } from '../../core/graphql/context.js';

/** For a service that needs a second permission key beyond the one on its field's @auth. */
export function requirePermission(ctx: Pick<RequestContext, 'permissions'>, key: string): void {
  if (!ctx.permissions.has(key)) throw new AppError('FORBIDDEN', 'You do not have access to this.');
}

/** The effective user of a FULL session. The guard has already checked; this narrows the type. */
export function requirePrincipal(ctx: Pick<RequestContext, 'principal'>): Principal {
  if (!ctx.principal) throw new AppError('UNAUTHENTICATED', 'Sign in to continue.');
  return ctx.principal;
}
