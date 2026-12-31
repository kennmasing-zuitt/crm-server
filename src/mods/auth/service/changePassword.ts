import { AppError } from '../../../core/errors/AppError.js';
import type { RequestContext } from '../../../core/graphql/context.js';
import { requirePrincipal } from '../../../shared/authz/requirePermission.js';
import { usersPort } from '../../users/index.js';
import { auditFailure, issueSession } from './advance.js';
import { assertPasswordAllowed } from './passwordPolicy.js';

/** Changes the caller's own password, ends every other session, keeps this one signed in. */
export async function changePassword(
  ctx: RequestContext,
  input: { currentPassword: string; newPassword: string },
): Promise<boolean> {
  const who = requirePrincipal(ctx);
  if (!(await usersPort.checkPassword(who.id, input.currentPassword))) {
    const wrong = new AppError('INVALID_CREDENTIALS', 'The current password is incorrect.');
    return auditFailure(ctx, 'auth.password-change', wrong);
  }
  assertPasswordAllowed(input.newPassword, who.email);
  if (input.newPassword === input.currentPassword) {
    throw new AppError('WEAK_PASSWORD', 'Choose a password different from the current one.');
  }
  const updated = await usersPort.setPassword(who.id, input.newPassword);
  await issueSession(ctx, updated, 'FULL');
  await ctx.audit({ action: 'auth.password-change', outcome: 'SUCCESS' });
  return true;
}
