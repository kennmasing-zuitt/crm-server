import { type HydratedDocument, type InferSchemaType, model, Schema } from 'mongoose';

import { baseOptions, ObjectId } from '../../../core/db/schema.js';

export const SESSION_STAGES = [
  'PASSWORD_CHANGE',
  'TOTP_ENROLMENT',
  'TOTP_CHALLENGE',
  'FULL',
] as const;

export const sessionSchema = new Schema(
  {
    /** SHA-256 hex of the cookie value. The cookie value itself is never stored. */
    tokenHash: { type: String, required: true },
    userId: { type: ObjectId, required: true },
    /** users.sessionEpoch at creation; a lower value than the user's ends the session. */
    epoch: { type: Number, required: true },
    stage: { type: String, enum: SESSION_STAGES, required: true },
    /** Written at most once a minute. */
    lastSeenAt: { type: Date, required: true },
    /** 10 minutes for pre-FULL stages, 12 hours for FULL. */
    absoluteExpiresAt: { type: Date, required: true },
    ip: { type: String, maxlength: 45 },
    userAgent: { type: String, maxlength: 300 },
  },
  { ...baseOptions, collection: 'sessions' },
);

sessionSchema.index({ tokenHash: 1 }, { unique: true });
sessionSchema.index({ userId: 1 });
sessionSchema.index({ absoluteExpiresAt: 1 }, { expireAfterSeconds: 0 });

export type Session = InferSchemaType<typeof sessionSchema>;
export type SessionDoc = HydratedDocument<Session>;
export const SessionModel = model('Session', sessionSchema);
