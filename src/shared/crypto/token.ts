import { createHash, randomBytes } from 'node:crypto';

/** 256-bit random value for a session cookie, base64url. */
export const newToken = () => randomBytes(32).toString('base64url');

/** Only this hash is stored; a database dump cannot be replayed as a cookie. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
