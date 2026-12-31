import QRCode from 'qrcode';

import type { RequestContext } from '../../../core/graphql/context.js';
import type { AuthState, TotpEnrolment } from '../../../generated/graphql.js';
import { usersPort } from '../../users/index.js';
import { advance, auditFailure, sessionUser } from './advance.js';
import { actorOf } from './identity.js';

export const QR_SIZE_PX = 240;

/** "JBSWY3DPEHPK3PXP..." in groups of four, as authenticator apps show manual keys. */
const grouped = (secret: string) => secret.match(/.{1,4}/g)?.join(' ') ?? secret;

/** State 2: a fresh pending secret (15 minutes) as an SVG QR code and the manual key. */
export async function beginTotpEnrolment(ctx: RequestContext): Promise<TotpEnrolment> {
  const user = await sessionUser(ctx);
  const { secret, otpauthUrl } = await usersPort.beginTotpEnrolment(user.id);
  const qrSvg = await QRCode.toString(otpauthUrl, { type: 'svg', width: QR_SIZE_PX, margin: 1 });
  return { qrSvg, manualKey: grouped(secret) };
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
