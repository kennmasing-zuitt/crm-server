import type { RequestContext } from '../../../core/graphql/context.js';
import { requirePrincipal } from '../../../shared/authz/requirePermission.js';
import { usersPort } from '../../users/index.js';
import { requireSession } from './advance.js';
import { deleteSession, deleteSessionsOfUser } from './sessions.js';

/** Ends this session, at any sign-in stage. */
export async function signOut(ctx: RequestContext): Promise<boolean> {
  const session = requireSession(ctx);
  await deleteSession(session.id);
  ctx.clearSessionCookie();
  if (ctx.principal) await ctx.audit({ action: 'auth.sign-out', outcome: 'SUCCESS' });
  return true;
}

/** Ends every session of the caller on every device: users.sessionEpoch += 1. */
export async function signOutEverywhere(ctx: RequestContext): Promise<boolean> {
  const who = requirePrincipal(ctx);
  await usersPort.bumpSessionEpoch(who.id);
  await deleteSessionsOfUser(who.id);
  ctx.clearSessionCookie();
  await ctx.audit({ action: 'auth.sign-out-everywhere', outcome: 'SUCCESS' });
  return true;
}
