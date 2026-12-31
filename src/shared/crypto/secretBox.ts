import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

import { env } from '../../core/config/env.js';

// AES-256-GCM for secrets at rest (TOTP secrets). Stored form: k1.<iv>.<tag>.<ciphertext>, each
// part base64url. "k1" is the key id, so the key can be rotated by adding k2 and re-sealing.
// The owner id is bound as additional authenticated data: a sealed value copied to another
// record fails to open.
const KEY_ID = 'k1';
const keys: Record<string, Buffer> = { [KEY_ID]: Buffer.from(env.TOTP_ENC_KEY, 'base64') };

export class SecretBoxError extends Error {}

export function seal(plain: string, ownerId: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keys[KEY_ID]!, iv);
  cipher.setAAD(Buffer.from(ownerId, 'utf8'));
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [KEY_ID, ...[iv, cipher.getAuthTag(), body].map((b) => b.toString('base64url'))].join('.');
}

export function open(sealed: string, ownerId: string): string {
  const [keyId, iv, tag, body] = sealed.split('.');
  const key = keyId ? keys[keyId] : undefined;
  if (!key || !iv || !tag || body === undefined)
    throw new SecretBoxError('Malformed sealed value.');
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
    decipher.setAAD(Buffer.from(ownerId, 'utf8'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(body, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    throw new SecretBoxError('Sealed value failed authentication.');
  }
}
