import { parseCookie } from 'cookie';
import type { Request, Response } from 'express';

import { env } from '../config/env.js';

// __Host- prefix: the browser accepts it only with Secure, Path=/ and no Domain, so a sibling
// host cannot set it. Over plain http (COOKIE_SECURE=false, dev only) the name is crm_sid.
// No Max-Age: a browser-session cookie; the server enforces idle and absolute expiry.
export const SESSION_COOKIE = env.COOKIE_SECURE ? '__Host-crm_sid' : 'crm_sid';
const ATTRIBUTES = `Path=/; HttpOnly; SameSite=Strict${env.COOKIE_SECURE ? '; Secure' : ''}`;

export function readSessionToken(req: Request): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  const value = parseCookie(header)[SESSION_COOKIE];
  return value && /^[A-Za-z0-9_-]{20,100}$/.test(value) ? value : undefined;
}

export function setSessionCookie(res: Response, token: string): void {
  res.append('Set-Cookie', `${SESSION_COOKIE}=${token}; ${ATTRIBUTES}`);
}

export function clearSessionCookie(res: Response): void {
  res.append('Set-Cookie', `${SESSION_COOKIE}=; ${ATTRIBUTES}; Max-Age=0`);
}
