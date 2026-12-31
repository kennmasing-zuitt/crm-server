import type { SeedContext } from '../../core/module.js';
import { hashPassword } from '../../shared/crypto/password.js';
import { seal } from '../../shared/crypto/secretBox.js';
import { currentStep, totpUri } from '../../shared/crypto/totp.js';
import { seedId } from '../../shared/seed/seedId.js';
import { DEMO_ACCOUNTS, demoEmail, demoTotpSecret } from '../../shared/seed/demo.js';
import { UserModel } from './db/user.model.js';

const CREATE_ONLY = { unlockFields: ['roleKey'] } as Record<string, unknown>;

/**
 * The twelve demo accounts (plan C section 7), pre-enrolled: password = SEED_DEMO_PASSWORD, TOTP
 * secret = base32(HMAC-SHA256(SEED_TOTP_ROOT, email))[0..32]. Idempotent: `_id` is
 * seedId('users:<email>') and an existing account is left exactly as it is. otpauth URIs go to the
 * mode-600 secrets file only (ctx.secret), never to stdout.
 */
export async function seed(ctx: SeedContext): Promise<void> {
  const passwordHash = await hashPassword(ctx.demoPassword);
  for (const account of DEMO_ACCOUNTS) {
    const email = demoEmail(account);
    const _id = seedId(`users:${email}`);
    const clash = await UserModel.exists({ email, _id: { $ne: _id } });
    if (clash) {
      ctx.log(`  ${email.padEnd(26)} (email used by another account, skipped)`);
      continue;
    }
    const secret = demoTotpSecret(ctx.totpRoot, email);
    const result = await UserModel.updateOne(
      { _id },
      {
        $setOnInsert: {
          email,
          name: { given: account.given, family: account.family },
          roleKey: account.roleKey,
          ...(account.team ? { team: account.team } : {}),
          passwordHash,
          passwordChangedAt: ctx.now,
          mustChangePassword: false,
          // lastStep two steps back: the current code is accepted on the first sign-in.
          totp: {
            secretEnc: seal(secret, String(_id)),
            enabledAt: ctx.now,
            lastStep: currentStep(ctx.now) - 2,
            failedCount: 0,
          },
        },
      },
      // Creation only: the role is written on insert, never on an existing account.
      { upsert: true, ...CREATE_ONLY },
    );
    const created = result.upsertedCount === 1;
    ctx.log(`  ${email.padEnd(26)} ${account.roleKey}${created ? '' : ' (exists, unchanged)'}`);
    if (created) ctx.secret(`${email}  ${totpUri(secret, email)}`);
  }
}
