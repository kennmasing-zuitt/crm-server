// Demo accounts (plan C section 7). This file imports only node:crypto so scripts/totp.mjs and
// the client e2e can use the same derivation (Node type stripping loads it as is).
import { createHmac } from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const DEMO_DOMAIN = 'crm.local';

/** RFC 4648 base32, no padding. */
export function base32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

/** The demo TOTP secret of an email: base32(HMAC-SHA256(SEED_TOTP_ROOT, email))[0..32]. */
export function demoTotpSecret(totpRoot: string, email: string): string {
  const mac = createHmac('sha256', totpRoot).update(email.trim().toLowerCase(), 'utf8').digest();
  return base32(mac).slice(0, 32);
}

export interface DemoAccount {
  /** Local part: <local>@crm.local. */
  local: string;
  roleKey:
    | 'SUPER_ADMIN'
    | 'REGULAR_ADMIN'
    | 'SUPPORT_ADMIN'
    | 'SALES_MANAGER'
    | 'SALES_REP'
    | 'MARKETING'
    | 'SUPPORT_AGENT'
    | 'VIEWER';
  given: string;
  family: string;
  team?: string;
}

/** The twelve demo accounts every writer and the e2e sign in with (plan C section 7). */
export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  { local: 'super', roleKey: 'SUPER_ADMIN', given: 'Maria Lourdes', family: 'Santos' },
  { local: 'regular', roleKey: 'REGULAR_ADMIN', given: 'Jose Ramon', family: 'Dela Cruz' },
  { local: 'support-admin', roleKey: 'SUPPORT_ADMIN', given: 'Angelica', family: 'Reyes' },
  { local: 'manager', roleKey: 'SALES_MANAGER', given: 'Antonio', family: 'Bautista', team: 'NCR' },
  { local: 'rep', roleKey: 'SALES_REP', given: 'Carmela', family: 'Villanueva', team: 'NCR' },
  { local: 'rep2', roleKey: 'SALES_REP', given: 'Paolo', family: 'Aquino', team: 'NCR' },
  { local: 'rep3', roleKey: 'SALES_REP', given: 'Kristine', family: 'Lim', team: 'Cebu' },
  { local: 'marketing', roleKey: 'MARKETING', given: 'Rafael', family: 'Mendoza' },
  { local: 'agent', roleKey: 'SUPPORT_AGENT', given: 'Flordeliza', family: 'Torres' },
  { local: 'agent2', roleKey: 'SUPPORT_AGENT', given: 'Ramil', family: 'Garcia' },
  { local: 'agent3', roleKey: 'SUPPORT_AGENT', given: 'Joy', family: 'Navarro' },
  { local: 'viewer', roleKey: 'VIEWER', given: 'Marites', family: 'Castillo' },
];

export const demoEmail = (account: Pick<DemoAccount, 'local'>) => `${account.local}@${DEMO_DOMAIN}`;
