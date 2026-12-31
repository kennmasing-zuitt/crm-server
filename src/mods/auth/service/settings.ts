import { AppError } from '../../../core/errors/AppError.js';
import type { RequestContext } from '../../../core/graphql/context.js';
import { requirePrincipal } from '../../../shared/authz/requirePermission.js';
import { type LockoutPolicy, usersPort } from '../../users/index.js';
import { SECURITY_BOUNDS, SecuritySettingsModel } from '../db/securitySettings.model.js';

export interface SecuritySettings {
  idleMinutes: number;
  lockoutThreshold: number;
  lockoutMinutes: number;
  version: number;
  updatedAt: Date | null;
}

const ID = 'security';
const CACHE_MS = 5_000;
const DEFAULTS: SecuritySettings = {
  idleMinutes: SECURITY_BOUNDS.idleMinutes.default,
  lockoutThreshold: SECURITY_BOUNDS.lockoutThreshold.default,
  lockoutMinutes: SECURITY_BOUNDS.lockoutMinutes.default,
  version: 0,
  updatedAt: null,
};

// Read on every request (idle check), so it is cached briefly; an update in this process clears
// it at once. One process serves the CRM (plan C), so no cross-process invalidation is needed.
let cached: { value: SecuritySettings; until: number } | null = null;

export function clearSettingsCache(): void {
  cached = null;
}

export async function getSettings(): Promise<SecuritySettings> {
  if (cached && cached.until > Date.now()) return cached.value;
  const doc = await SecuritySettingsModel.findById(ID).lean();
  const value: SecuritySettings = doc
    ? {
        idleMinutes: doc.idleMinutes,
        lockoutThreshold: doc.lockoutThreshold,
        lockoutMinutes: doc.lockoutMinutes,
        version: doc.version,
        updatedAt: (doc as { updatedAt?: Date }).updatedAt ?? null,
      }
    : DEFAULTS;
  cached = { value, until: Date.now() + CACHE_MS };
  return value;
}

export async function lockoutPolicy(): Promise<LockoutPolicy> {
  const s = await getSettings();
  return { threshold: s.lockoutThreshold, lockMs: s.lockoutMinutes * 60_000 };
}

export interface SettingsInput {
  idleMinutes: number;
  lockoutThreshold: number;
  lockoutMinutes: number;
}

/**
 * updateSecuritySettings [security:manage]: a fresh TOTP code first (graft 4, step-up), then a
 * bounded, versioned write of the singleton. Audited in category SECURITY.
 */
export async function updateSettings(
  ctx: RequestContext,
  input: SettingsInput,
  expectedVersion: number,
  stepUpCode: string | undefined,
): Promise<SecuritySettings> {
  const who = requirePrincipal(ctx);
  await usersPort.requireStepUp(who.id, stepUpCode);
  clearSettingsCache();
  const current = await getSettings();
  // The singleton exists from here on (defaults, version 0); two first writers race safely.
  await SecuritySettingsModel.updateOne(
    { _id: ID },
    { $setOnInsert: { version: 0 } },
    { upsert: true, setDefaultsOnInsert: true },
  ).catch((error: unknown) => {
    if ((error as { code?: number }).code !== 11000) throw error;
  });
  const written = await SecuritySettingsModel.findOneAndUpdate(
    { _id: ID, version: expectedVersion },
    { $set: input, $inc: { version: 1 } },
    { returnDocument: 'after', runValidators: true },
  ).lean();
  clearSettingsCache();
  if (!written) {
    const now = await getSettings();
    throw new AppError('VERSION_CONFLICT', 'The settings were changed by someone else.', {
      currentVersion: now.version,
    });
  }
  const changed = (Object.keys(input) as (keyof SettingsInput)[]).filter(
    (key) => input[key] !== current[key],
  );
  await ctx.audit({
    action: 'security.settings-update',
    outcome: 'SUCCESS',
    category: 'SECURITY',
    targetType: 'SETTINGS',
    meta: { changed, version: written.version },
  });
  return getSettings();
}
