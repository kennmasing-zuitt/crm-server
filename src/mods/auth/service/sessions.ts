import type { RequestContext, SessionStage } from '../../../core/graphql/context.js';
import { hashToken, newToken } from '../../../shared/crypto/token.js';
import { SessionModel } from '../db/session.model.js';

/** Idle limit of a FULL session: 8 hours without a request signs out (BRIEF.md). */
export const IDLE_MS = 8 * 60 * 60 * 1000;
/** Absolute life of a FULL session. */
export const FULL_TTL_MS = 12 * 60 * 60 * 1000;
/** Absolute life of a session that has not passed the second factor. */
export const PRE_FULL_TTL_MS = 10 * 60 * 1000;
/** lastSeenAt is written at most this often. */
export const TOUCH_MS = 60 * 1000;

export interface NewSession {
  userId: string;
  epoch: number;
  stage: SessionStage;
}

/** Inserts a session and returns the cookie value. Only its SHA-256 is stored. */
export async function createSession(
  input: NewSession,
  ctx: Pick<RequestContext, 'ip' | 'userAgent'>,
): Promise<string> {
  const token = newToken();
  const now = Date.now();
  await SessionModel.create({
    tokenHash: hashToken(token),
    userId: input.userId,
    epoch: input.epoch,
    stage: input.stage,
    lastSeenAt: new Date(now),
    absoluteExpiresAt: new Date(now + (input.stage === 'FULL' ? FULL_TTL_MS : PRE_FULL_TTL_MS)),
    ip: ctx.ip.slice(0, 45) || undefined,
    userAgent: ctx.userAgent.slice(0, 300) || undefined,
  });
  return token;
}

export const findSessionByToken = (token: string) =>
  SessionModel.findOne({ tokenHash: hashToken(token) }).lean();

export async function touchSession(id: unknown, lastSeenAt: Date, now: Date): Promise<void> {
  if (now.getTime() - lastSeenAt.getTime() < TOUCH_MS) return;
  await SessionModel.updateOne({ _id: id }, { $set: { lastSeenAt: now } });
}

export async function deleteSession(id: unknown): Promise<void> {
  await SessionModel.deleteOne({ _id: id });
}

export async function deleteSessionsOfUser(userId: string): Promise<void> {
  await SessionModel.deleteMany({ userId });
}
