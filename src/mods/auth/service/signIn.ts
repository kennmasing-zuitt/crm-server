import type { RequestContext } from '../../../core/graphql/context.js';
import type { AuthState } from '../../../generated/graphql.js';
import { type AuthUser, usersPort } from '../../users/index.js';
import { advance, auditFailure, stageAfterPassword } from './advance.js';

/** State 0 -> 1, 2 or 3. A correct password alone never gives a FULL session. */
export async function signIn(
  ctx: RequestContext,
  input: { email: string; password: string },
): Promise<AuthState> {
  let user: AuthUser;
  try {
    user = await usersPort.verifyCredentials(input.email, input.password);
  } catch (error) {
    // The submitted email is not stored (it may be a mistyped password); the account id is,
    // when the email names one.
    const known = await usersPort.byEmail(input.email);
    return auditFailure(ctx, 'auth.sign-in', error, known ?? undefined);
  }
  return advance(ctx, user, stageAfterPassword(user));
}
