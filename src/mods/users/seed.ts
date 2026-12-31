import { Types } from 'mongoose';

import type { PersonNameData } from '../../core/graphql/context.js';
import type { SeedContext } from '../../core/module.js';
import { hashPassword } from '../../shared/crypto/password.js';
import { seal } from '../../shared/crypto/secretBox.js';
import { currentStep, totpUri } from '../../shared/crypto/totp.js';
import { demoEmail, demoTotpSecret } from '../../seed/demo.js';
import type { RoleKey } from '../roles/index.js';
import { UserModel } from './db/user.model.js';

/** One demo account per role, at <role-slug>@crm.local. */
export const DEMO_PEOPLE: Record<RoleKey, PersonNameData> = {
  SUPER_ADMIN: { given: 'Maria Lourdes', family: 'Santos' },
  REGULAR_ADMIN: { given: 'Jose Ramon', family: 'Dela Cruz' },
  SUPPORT_ADMIN: { given: 'Angelica', family: 'Reyes' },
  SALES_MANAGER: { given: 'Antonio', family: 'Bautista' },
  SALES_REP: { given: 'Carmela', family: 'Villanueva' },
  MARKETING: { given: 'Rafael', family: 'Mendoza' },
  SUPPORT_AGENT: { given: 'Flordeliza', family: 'Torres' },
  VIEWER: { given: 'Marites', family: 'Castillo' },
};

async function upsert(roleKey: RoleKey, ctx: SeedContext): Promise<void> {
  const email = demoEmail(roleKey);
  if (await UserModel.exists({ email })) {
    ctx.log(`  ${roleKey.padEnd(13)} ${email}  (exists, unchanged)`);
    return;
  }
  const _id = new Types.ObjectId();
  const secret = demoTotpSecret(ctx.demoPassword, email);
  await UserModel.create({
    _id,
    email,
    name: DEMO_PEOPLE[roleKey],
    roleKey,
    passwordHash: await hashPassword(ctx.demoPassword),
    passwordChangedAt: new Date(),
    mustChangePassword: false,
    // lastStep two steps back: the current code is accepted on the first sign-in.
    totp: {
      secretEnc: seal(secret, String(_id)),
      enabledAt: new Date(),
      lastStep: currentStep() - 2,
    },
  });
  ctx.log(`  ${roleKey.padEnd(13)} ${email}`);
  ctx.secret(`${email}  ${totpUri(secret, email)}`);
}

/**
 * Demo accounts for every role. Password = SEED_DEMO_PASSWORD; each TOTP secret is derived from
 * it and the email, so scripts can sign in without stored secrets. otpauth URIs go to the
 * secrets file only (ctx.secret), never to stdout.
 */
export async function seed(ctx: SeedContext): Promise<void> {
  for (const roleKey of Object.keys(DEMO_PEOPLE) as RoleKey[]) await upsert(roleKey, ctx);
}
