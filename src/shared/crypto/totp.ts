import { generate, generateSecret, generateURI, verify } from 'otplib';

// RFC 6238 with the values Google Authenticator supports: SHA-1, 6 digits, 30 s step.
export const TOTP_PERIOD = 30;
export const TOTP_ISSUER = 'CRM';
const CODE = /^\d{6}$/;

export const newTotpSecret = () => generateSecret();

export const totpUri = (secret: string, email: string) =>
  generateURI({ issuer: TOTP_ISSUER, label: email, secret });

export const currentStep = (now = new Date()) => Math.floor(now.getTime() / 1000 / TOTP_PERIOD);

/**
 * Checks a code one step either side of now. Returns the matched 30 s step, or null.
 * `afterStep` rejects a step already used (replay protection, first of two layers; the caller
 * then stores the step with a conditional update).
 */
export async function matchTotp(
  secret: string,
  code: string,
  afterStep?: number | null,
): Promise<number | null> {
  if (!CODE.test(code)) return null;
  try {
    const result = await verify({
      secret,
      token: code,
      epoch: Math.floor(Date.now() / 1000),
      epochTolerance: TOTP_PERIOD,
      ...(typeof afterStep === 'number' ? { afterTimeStep: afterStep } : {}),
    });
    const step = result.valid ? (result as { timeStep?: unknown }).timeStep : null;
    return typeof step === 'number' ? step : null;
  } catch {
    return null;
  }
}

/** The code for a moment in time (tests, and the seed runner's self-check). */
export const totpAt = (secret: string, at = new Date()) =>
  generate({ secret, epoch: Math.floor(at.getTime() / 1000) });
