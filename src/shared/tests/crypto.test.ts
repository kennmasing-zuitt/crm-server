import { describe, expect, it } from 'vitest';

import { hashPassword, needsRehash, verifyPassword } from '../crypto/password.js';
import { open, seal, SecretBoxError } from '../crypto/secretBox.js';
import { EFF_SHORT_WORDS } from '../crypto/data/effShortWords.js';
import {
  newTempPassword,
  TEMP_PASSWORD_WORDLIST,
  tempPasswordExpiry,
} from '../crypto/tempPassword.js';
import { hashToken, newToken } from '../crypto/token.js';
import { currentStep, matchTotp, newTotpSecret, totpAt, totpUri } from '../crypto/totp.js';

const USER_A = '64a000000000000000000001';
const USER_B = '64a000000000000000000002';

describe('secret box (AES-256-GCM, user id as AAD)', () => {
  const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

  it('round trip: k1.<iv>.<tag>.<ciphertext>, a new IV every time', () => {
    const first = seal(secret, USER_A);
    const second = seal(secret, USER_A);
    expect(first).toMatch(/^k1\.[\w-]{16}\.[\w-]{22}\.[\w-]+$/);
    expect(first).not.toBe(second);
    expect(first).not.toContain(secret);
    expect(open(first, USER_A)).toBe(secret);
    expect(open(second, USER_A)).toBe(secret);
  });

  it('wrong AAD: a sealed secret copied to another user fails to open', () => {
    expect(() => open(seal(secret, USER_A), USER_B)).toThrow(SecretBoxError);
  });

  it('tamper: a changed ciphertext, tag or IV fails to open', () => {
    const [key, iv, tag, body] = seal(secret, USER_A).split('.') as [
      string,
      string,
      string,
      string,
    ];
    const flip = (part: string) =>
      part.startsWith('A') ? `B${part.slice(1)}` : `A${part.slice(1)}`;
    expect(() => open([key, iv, tag, flip(body)].join('.'), USER_A)).toThrow(SecretBoxError);
    expect(() => open([key, iv, flip(tag), body].join('.'), USER_A)).toThrow(SecretBoxError);
    expect(() => open([key, flip(iv), tag, body].join('.'), USER_A)).toThrow(SecretBoxError);
  });

  it('refuses an unknown key id and a malformed value', () => {
    const [, iv, tag, body] = seal(secret, USER_A).split('.');
    expect(() => open(['k9', iv, tag, body].join('.'), USER_A)).toThrow(/Malformed/);
    expect(() => open('not-sealed', USER_A)).toThrow(/Malformed/);
    expect(() => open(secret, USER_A)).toThrow(SecretBoxError);
  });
});

describe('password hashing (argon2id)', () => {
  it('hashes with the OWASP minimum parameters and verifies', async () => {
    const phc = await hashPassword('tatlong bibe sa sapa');
    expect(phc).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifyPassword(phc, 'tatlong bibe sa sapa')).toBe(true);
    expect(await verifyPassword(phc, 'tatlong bibe sa ilog')).toBe(false);
    expect(await verifyPassword('not a hash', 'x')).toBe(false);
    expect(needsRehash(phc)).toBe(false);
  });

  it('normalises with NFKC and flags weaker parameters for rehash', async () => {
    const phc = await hashPassword('caf\u00e9 sa umaga 2026');
    expect(await verifyPassword(phc, 'cafe\u0301 sa umaga 2026')).toBe(true);
    expect(needsRehash('$argon2id$v=19$m=4096,t=2,p=1$c2FsdA$aGFzaA')).toBe(true);
    expect(needsRehash('$2b$10$abcdefghijklmnopqrstuv')).toBe(true);
  });
});

describe('tokens and temporary passwords', () => {
  it('session token: 256 random bits, stored only as SHA-256 hex', () => {
    const token = newToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newToken()).not.toBe(token);
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).toBe(hashToken(token));
  });

  it('temporary password: five words from the EFF short list minus yo-yo, valid 72 hours', () => {
    expect(new Set(EFF_SHORT_WORDS).size).toBe(1296);
    expect(TEMP_PASSWORD_WORDLIST).toHaveLength(1295);
    expect(TEMP_PASSWORD_WORDLIST.some((word) => word.includes('-'))).toBe(false);
    const value = newTempPassword();
    expect(newTempPassword()).not.toBe(value);
    // Many draws, so a word holding the separator ("yo-yo", 5 in 1296 per draw) cannot slip through.
    for (let i = 0; i < 2000; i += 1) {
      const words = newTempPassword().split('-');
      expect(words).toHaveLength(5);
      expect(words.every((word) => TEMP_PASSWORD_WORDLIST.includes(word))).toBe(true);
    }
    const now = new Date('2026-12-24T00:00:00.000Z');
    expect(tempPasswordExpiry(now).toISOString()).toBe('2026-12-27T00:00:00.000Z');
  });
});

describe('TOTP (RFC 6238: SHA-1, 6 digits, 30 s)', () => {
  it('matches the RFC 6238 SHA-1 test vector', async () => {
    // RFC 6238 appendix B: ASCII 12345678901234567890 as base32 (the 16 characters repeat);
    // T = 59 s gives 94287082 with 8 digits, so 287082 with 6.
    const rfcVector = 'GEZDGNBVGY3TQOJQ'.repeat(2);
    expect(await totpAt(rfcVector, new Date(59_000))).toBe('287082');
  });

  it('returns the matched step, and refuses a step at or before afterStep', async () => {
    const secret = newTotpSecret();
    const code = await totpAt(secret);
    const step = await matchTotp(secret, code);
    expect(Math.abs(step! - currentStep())).toBeLessThanOrEqual(1);
    expect(await matchTotp(secret, code, step)).toBeNull();
    expect(await matchTotp(secret, code, step! - 1)).toBe(step);
  });

  it('refuses malformed codes without throwing', async () => {
    const secret = newTotpSecret();
    for (const code of ['', '12345', '1234567', 'abcdef', '12 456', '１２３４５６']) {
      expect(await matchTotp(secret, code)).toBeNull();
    }
  });

  it('builds an otpauth URI Google Authenticator accepts', () => {
    const uri = totpUri('JBSWY3DPEHPK3PXP', 'sales-rep@crm.local');
    expect(uri).toBe('otpauth://totp/CRM:sales-rep%40crm.local?secret=JBSWY3DPEHPK3PXP&issuer=CRM');
  });
});
