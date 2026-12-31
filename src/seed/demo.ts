import { createHmac } from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** Sign-in email of the demo account of a role: SALES_REP -> sales-rep@crm.local. */
export const demoEmail = (roleKey: string) =>
  `${roleKey.toLowerCase().replace(/_/g, '-')}@crm.local`;

/** Deterministic demo TOTP secret per email (base32, 160 bits), derived from the demo password. */
export function demoTotpSecret(demoPassword: string, email: string): string {
  const bytes = createHmac('sha1', demoPassword).update(`totp:${email}`).digest();
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}
