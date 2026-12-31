import { type InferSchemaType, model, Schema } from 'mongoose';

/** Bounds Super Admin may set (DECISIONS row 13) and the defaults (DECISIONS row 11). */
export const SECURITY_BOUNDS = {
  idleMinutes: { min: 15, max: 480, default: 480 },
  lockoutThreshold: { min: 3, max: 10, default: 5 },
  lockoutMinutes: { min: 5, max: 60, default: 15 },
} as const;

const bounded = (key: keyof typeof SECURITY_BOUNDS) => ({
  type: Number,
  required: true,
  min: SECURITY_BOUNDS[key].min,
  max: SECURITY_BOUNDS[key].max,
  default: SECURITY_BOUNDS[key].default,
  validate: { validator: Number.isInteger, message: `${key} must be a whole number.` },
});

/** The singleton `_id: 'security'` (plan C section 2). Absent = defaults. */
export const securitySettingsSchema = new Schema(
  {
    _id: { type: String, enum: ['security'], required: true },
    idleMinutes: bounded('idleMinutes'),
    lockoutThreshold: bounded('lockoutThreshold'),
    lockoutMinutes: bounded('lockoutMinutes'),
    version: { type: Number, required: true, default: 0 },
  },
  { timestamps: true, strict: 'throw', collection: 'security_settings' },
);

export type SecuritySettingsDoc = InferSchemaType<typeof securitySettingsSchema>;
export const SecuritySettingsModel = model('SecuritySettings', securitySettingsSchema);
