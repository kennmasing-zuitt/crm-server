import { AppError } from '../../../core/errors/AppError.js';
import type { RequestContext, SessionInfo, SessionStage } from '../../../core/graphql/context.js';
import type { AuthState } from '../../../generated/graphql.js';
import { type AuthUser, usersPort } from '../../users/index.js';
import { actorOf } from './identity.js';
import { meOf } from './me.js';
import { endSession } from './sessionEnd.js';
import { createSession } from './sessions.js';

/** The stage a user with a correct password lands in. Every account needs its authenticator. */
export function stageAfterPassword(user: AuthUser): SessionStage {
  if (user.mustChangePassword) return 'PASSWORD_CHANGE';
  return user.totpEnrolled ? 'TOTP_CHALLENGE' : 'TOTP_ENROLMENT';
}

/** Every transition issues a new cookie value (no fixation): old row out, new row in. */
export async function issueSession(
  ctx: RequestContext,
  user: AuthUser,
  stage: SessionStage,
): Promise<void> {
  if (ctx.session) await endSession(ctx.session.id);
  const token = await createSession({ userId: user.id, epoch: user.sessionEpoch, stage }, ctx);
  ctx.setSessionCookie(token);
}

/** Moves the sign-in to its next stage and returns what the client needs to show that step. */
export async function advance(
  ctx: RequestContext,
  user: AuthUser,
  stage: SessionStage,
): Promise<AuthState> {
  await issueSession(ctx, user, stage);
  if (stage !== 'FULL') return { stage, me: null };
  await usersPort.recordSignIn(user.id);
  await ctx.audit({ action: 'auth.sign-in', outcome: 'SUCCESS', actor: actorOf(user) });
  return { stage, me: meOf(user) };
}

/** The session of a staged call. The guard has checked the stage; this narrows the type. */
export function requireSession(ctx: RequestContext): SessionInfo {
  if (!ctx.session) throw new AppError('UNAUTHENTICATED', 'Sign in to continue.');
  return ctx.session;
}

/** The account behind a pre-FULL session. */
export async function sessionUser(ctx: RequestContext): Promise<AuthUser> {
  const user = await usersPort.getAuthUser(requireSession(ctx).userId);
  if (!user) throw new AppError('UNAUTHENTICATED', 'Sign in to continue.');
  return user;
}

/**
 * Writes a FAILURE event for an AppError (plus an `auth.lockout` event when this failure locked
 * the account), then rethrows whatever was thrown. `meta` holds ids and codes only.
 */
export async function auditFailure(
  ctx: RequestContext,
  action: string,
  error: unknown,
  user?: AuthUser,
  meta: Record<string, unknown> = {},
): Promise<never> {
  if (error instanceof AppError) {
    const who = {
      actor: user ? actorOf(user) : undefined,
      targetId: user?.id,
      targetType: user ? ('USER' as const) : undefined,
    };
    await ctx.audit({ action, outcome: 'FAILURE', ...who, meta: { ...meta, code: error.code } });
    if (error.lockedNow) {
      await ctx.audit({
        action: 'auth.lockout',
        outcome: 'SUCCESS',
        ...who,
        meta: { after: action },
      });
    }
  }
  throw error;
}
