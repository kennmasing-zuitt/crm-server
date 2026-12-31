import { type HydratedDocument, type InferSchemaType, model, Schema } from 'mongoose';

import { baseOptions, DATE_ONLY, ObjectId } from '../../../core/db/schema.js';
import { personNameSchema } from '../../../shared/db/personName.js';

export const LIFECYCLES = ['LEAD', 'PROSPECT', 'CUSTOMER', 'CHURNED'] as const;
export const CONTACT_SOURCES = ['WEB', 'REFERRAL', 'EVENT', 'OUTBOUND', 'OTHER'] as const;
export const GENDERS = ['FEMALE', 'MALE', 'OTHER', 'UNDISCLOSED'] as const;
/** Lengths are after trim + NFC (the DTO normalises before the model sees the value). */
export const CONTACT_LIMITS = {
  email: 254,
  phone: 16,
  jobTitle: 80,
  place: 60,
  tags: 20,
  tag: 30,
} as const;
export const E164 = /^\+[1-9]\d{6,14}$/;

export const contactSchema = new Schema(
  {
    /** given/family 1-60 (shared person name). */
    name: { type: personNameSchema, required: true },
    /** Lowercased; unique among contacts that have one (partial index). */
    email: { type: String, lowercase: true, trim: true, maxlength: CONTACT_LIMITS.email },
    /** E.164, e.g. +639171234567. */
    phone: { type: String, match: E164, maxlength: CONTACT_LIMITS.phone },
    jobTitle: { type: String, trim: true, maxlength: CONTACT_LIMITS.jobTitle },
    companyId: ObjectId,
    /** Scope O/T reads this field. */
    ownerId: { type: ObjectId, required: true },
    lifecycle: { type: String, enum: LIFECYCLES, required: true, default: 'LEAD' },
    source: { type: String, enum: CONTACT_SOURCES },
    /** Manila calendar date 'YYYY-MM-DD'. Masked for Support Admin and Viewer. */
    birthDate: { type: String, match: DATE_ONLY },
    gender: { type: String, enum: GENDERS },
    city: { type: String, trim: true, maxlength: CONTACT_LIMITS.place },
    province: { type: String, trim: true, maxlength: CONTACT_LIMITS.place },
    /** ISO 3166-1 alpha-2. */
    country: { type: String, default: 'PH', match: /^[A-Z]{2}$/ },
    tags: {
      type: [{ type: String, trim: true, minlength: 1, maxlength: CONTACT_LIMITS.tag }],
      default: [],
      validate: {
        validator: (list: string[]) => list.length <= CONTACT_LIMITS.tags,
        message: `At most ${CONTACT_LIMITS.tags} tags.`,
      },
    },
    /** Lowercased name parts, email and phone digits; maintained by the service (prefix search). */
    searchTokens: { type: [String], default: [] },
    /** Moved by timeline hooks on every activity kind (TIMELINE_KIND_INFO.activity). */
    lastActivityAt: Date,
    /** Never hard-deleted. */
    archived: { type: Boolean, required: true, default: false },
    /** Optimistic concurrency: edits filter on {version: expectedVersion} and $inc it. */
    version: { type: Number, required: true, default: 1 },
  },
  { ...baseOptions, collection: 'contacts' },
);

contactSchema.index(
  { email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string' } } },
);
contactSchema.index({ searchTokens: 1 });
contactSchema.index({ ownerId: 1, archived: 1, 'name.family': 1 });
contactSchema.index({ companyId: 1 });
contactSchema.index({ lifecycle: 1, province: 1 });
// contacts(sort: LAST_ACTIVITY_DESC | CREATED_DESC): archived equality, then the order with _id.
contactSchema.index({ archived: 1, lastActivityAt: -1, _id: -1 });
contactSchema.index({ archived: 1, createdAt: -1, _id: -1 });

export type Contact = InferSchemaType<typeof contactSchema>;
export type ContactDoc = HydratedDocument<Contact>;
export const ContactModel = model('Contact', contactSchema);
