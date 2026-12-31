import { AppError } from '../../../core/errors/AppError.js';
import type { RequestContext } from '../../../core/graphql/context.js';
import type { AuthState } from '../../../generated/graphql.js';
import { usersPort } from '../../users/index.js';
import { advance, sessionUser, stageAfterPassword } from './advance.js';
import { actorOf } from './identity.js';
import { assertPasswordAllowed } from './passwordPolicy.js';

/** State 1 -> 2 or 3: replaces the temporary password. */
export async function setNewPassword(ctx: RequestContext, newPassword: string): Promise<AuthState> {
  const user = await sessionUser(ctx);
  assertPasswordAllowed(newPassword, user.email);
  if (await usersPort.checkPassword(user.id, newPassword)) {
    throw new AppError('WEAK_PASSWORD', 'Choose a password different from the temporary one.');
  }
  const updated = await usersPort.setPassword(user.id, newPassword);
  await ctx.audit({
    action: 'auth.password-change',
    outcome: 'SUCCESS',
    actor: actorOf(updated),
    meta: { forced: true },
  });
  return advance(ctx, updated, stageAfterPassword(updated));
}
