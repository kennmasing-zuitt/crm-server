import { type HydratedDocument, type InferSchemaType, model, Schema } from 'mongoose';

import { ObjectId } from '../../../core/db/schema.js';
import { ROLE_KEYS } from '../../roles/index.js';

export const AUDIT_CATEGORIES = ['AUTH', 'ACCOUNT', 'SECURITY'] as const;
/** Why a DENIED event was refused (graft 7). */
export const DENY_REASONS = ['PERMISSION', 'SCOPE', 'RANK'] as const;
export const AUDIT_OUTCOMES = ['SUCCESS', 'DENIED', 'FAILURE'] as const;
export const AUDIT_TARGET_TYPES = ['USER', 'SETTINGS', 'RECORD'] as const;
export const MAX_TARGET_IDS = 50;
export const MAX_META_BYTES = 2048;

export const auditEventSchema = new Schema(
  {
    at: { type: Date, required: true },
    category: { type: String, enum: AUDIT_CATEGORIES, required: true },
    /** '<module>.<verb>', e.g. 'users.view'. */
    action: { type: String, required: true, maxlength: 60 },
    outcome: { type: String, enum: AUDIT_OUTCOMES, required: true },
    /** Set exactly when outcome is DENIED. */
    reason: {
      type: String,
      enum: DENY_REASONS,
      required: function (this: { outcome?: string }) {
        return this.outcome === 'DENIED';
      },
    },
    /** The person who acted. Absent for a failed sign-in of an unknown email. */
    actorId: ObjectId,
    /** Snapshots: they stay true after a rename. */
    actorName: { type: String, maxlength: 200 },
    actorRoleKey: { type: String, enum: ROLE_KEYS },
    targetType: { type: String, enum: AUDIT_TARGET_TYPES },
    targetId: ObjectId,
    /** List reads. */
    targetIds: {
      type: [ObjectId],
      default: undefined,
      validate: {
        validator: (list: unknown[] | undefined) => !list || list.length <= MAX_TARGET_IDS,
        message: `At most ${MAX_TARGET_IDS} target ids.`,
      },
    },
    ip: { type: String, maxlength: 45 },
    userAgent: { type: String, maxlength: 300 },
    requestId: { type: String, maxlength: 36 },
    /** Ids, counts, changed field names; never free text, passwords or codes. */
    meta: {
      type: Schema.Types.Mixed,
      validate: {
        validator: (meta: unknown) =>
          meta == null || Buffer.byteLength(JSON.stringify(meta), 'utf8') <= MAX_META_BYTES,
        message: `meta is limited to ${MAX_META_BYTES} bytes.`,
      },
    },
  },
  { strict: 'throw', collection: 'audit_events' },
);

auditEventSchema.index({ at: -1 });
auditEventSchema.index({ actorId: 1, at: -1 });
auditEventSchema.index({ category: 1, at: -1 });

// Append-only: every update and delete through the model throws. No TTL.
const refuse = () => {
  throw new Error('audit_events is append-only.');
};
auditEventSchema.pre(
  [
    'updateOne',
    'updateMany',
    'findOneAndUpdate',
    'replaceOne',
    'findOneAndReplace',
    'deleteOne',
    'deleteMany',
    'findOneAndDelete',
  ],
  refuse,
);
auditEventSchema.pre('deleteOne', { document: true, query: false }, refuse);
auditEventSchema.pre('updateOne', { document: true, query: false }, refuse);
auditEventSchema.pre('save', function () {
  if (!this.isNew) refuse();
});

export type AuditEvent = InferSchemaType<typeof auditEventSchema>;
export type AuditEventDoc = HydratedDocument<AuditEvent>;
export const AuditEventModel = model('AuditEvent', auditEventSchema);
