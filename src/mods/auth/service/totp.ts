import QRCode from 'qrcode';

import type { RequestContext } from '../../../core/graphql/context.js';
import type { AuthState, TotpEnrolment } from '../../../generated/graphql.js';
import { usersPort } from '../../users/index.js';
import { advance, auditFailure, sessionUser } from './advance.js';
import { actorOf } from './identity.js';

export const QR_SIZE_PX = 240;

/** State 2: a fresh pending secret as QR image, otpauth URI and base32 text for manual entry. */
export async function beginTotpEnrolment(ctx: RequestContext): Promise<TotpEnrolment> {
  const user = await sessionUser(ctx);
  const { secret, otpauthUrl } = await usersPort.beginTotpEnrolment(user.id);
  const qrDataUrl = await QRCode.toDataURL(otpauthUrl, { width: QR_SIZE_PX, margin: 1 });
  return { qrDataUrl, otpauthUrl, secret };
}

/** State 2 -> 4: the first code proves the app holds the secret. */
export async function confirmTotpEnrolment(ctx: RequestContext, code: string): Promise<AuthState> {
  const user = await sessionUser(ctx);
  try {
    await usersPort.confirmTotpEnrolment(user.id, code);
  } catch (error) {
    return auditFailure(ctx, 'auth.totp-enrol', error, user);
  }
  await ctx.audit({ action: 'auth.totp-enrol', outcome: 'SUCCESS', actor: actorOf(user) });
  return advance(ctx, { ...user, totpEnrolled: true }, 'FULL');
}

/** State 3 -> 4. */
export async function verifyTotp(ctx: RequestContext, code: string): Promise<AuthState> {
  const user = await sessionUser(ctx);
  try {
    await usersPort.consumeTotp(user.id, code);
  } catch (error) {
    return auditFailure(ctx, 'auth.totp', error, user);
  }
  return advance(ctx, user, 'FULL');
}
