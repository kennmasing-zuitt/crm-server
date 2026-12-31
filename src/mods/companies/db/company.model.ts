import { type HydratedDocument, type InferSchemaType, model, Schema } from 'mongoose';

import { baseOptions, ObjectId } from '../../../core/db/schema.js';

/**
 * The duplicate key of a company name: NFKC, lowercase, punctuation dropped, spaces collapsed.
 * "Ayala Land, Inc." and "ayala land inc" collide (COMPANY_NAME_TAKEN).
 */
export function companyNameNorm(name: string): string {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Fixed list of 12 (PH market). Absent = not recorded. */
export const INDUSTRIES = [
  'AGRICULTURE',
  'BPO',
  'CONSTRUCTION',
  'EDUCATION',
  'FINANCE',
  'FOOD_BEVERAGE',
  'HEALTHCARE',
  'LOGISTICS',
  'MANUFACTURING',
  'REAL_ESTATE',
  'RETAIL',
  'TECHNOLOGY',
] as const;
/** Employee head-count bands. */
export const COMPANY_SIZES = [
  'S_1_10',
  'S_11_50',
  'S_51_200',
  'S_201_1000',
  'S_1000_PLUS',
] as const;
export const COMPANY_LIMITS = { name: 120, domain: 253, place: 60, phone: 16 } as const;
const E164 = /^\+[1-9]\d{6,14}$/;
const DOMAIN = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const companySchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: COMPANY_LIMITS.name,
    },
    /** companyNameNorm(name), set on validate; unique (COMPANY_NAME_TAKEN). */
    nameNorm: { type: String, required: true },
    /** Bare host, lowercased: 'ayalaland.com.ph'. */
    domain: { type: String, lowercase: true, trim: true, match: DOMAIN, maxlength: 253 },
    industry: { type: String, enum: INDUSTRIES },
    size: { type: String, enum: COMPANY_SIZES },
    city: { type: String, trim: true, maxlength: COMPANY_LIMITS.place },
    province: { type: String, trim: true, maxlength: COMPANY_LIMITS.place },
    phone: { type: String, match: E164, maxlength: COMPANY_LIMITS.phone },
    /** Scope O/T reads this field. */
    ownerId: { type: ObjectId, required: true },
    /** Lowercased name words and domain; maintained by the service (prefix search). */
    searchTokens: { type: [String], default: [] },
    lastActivityAt: Date,
    archived: { type: Boolean, required: true, default: false },
    version: { type: Number, required: true, default: 1 },
  },
  { ...baseOptions, collection: 'companies' },
);

companySchema.index({ nameNorm: 1 }, { unique: true });
companySchema.index({ searchTokens: 1 });
companySchema.index({ ownerId: 1, archived: 1 });
// companies(sort: LAST_ACTIVITY_DESC | CREATED_DESC): archived equality, then the order with _id.
companySchema.index({ archived: 1, lastActivityAt: -1, _id: -1 });
companySchema.index({ archived: 1, createdAt: -1, _id: -1 });

companySchema.pre('validate', function setNameNorm() {
  if (typeof this.name === 'string') this.nameNorm = companyNameNorm(this.name);
});
// Renames through an update operator keep the duplicate key in step.
companySchema.pre(['updateOne', 'findOneAndUpdate'], function syncNameNorm() {
  const update = this.getUpdate() as Record<string, Record<string, unknown> | unknown> | null;
  if (!update || Array.isArray(update)) return;
  const set = (update.$set ?? {}) as Record<string, unknown>;
  const name = set.name ?? update.name;
  if (typeof name === 'string') update.$set = { ...set, nameNorm: companyNameNorm(name) };
});

export type Company = InferSchemaType<typeof companySchema>;
export type CompanyDoc = HydratedDocument<Company>;
export const CompanyModel = model('Company', companySchema);
