import { z } from 'zod';

import { manilaDate } from '../../../shared/time/manila.js';
import {
  dateOnly,
  expectedVersion,
  objectId,
  optionalEmail,
  optionalObjectId,
  optionalText,
  personName,
  text,
} from '../../../shared/validation/fields.js';
import { issue } from '../../../shared/validation/parse.js';
import { LIST_SORTS } from '../../companies/index.js';
import { CONTACT_LIMITS, CONTACT_SOURCES, E164, GENDERS, LIFECYCLES } from '../db/contact.model.js';

const nullToUndefined = (v: unknown) => (v === null ? undefined : v);
const optionalEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess(nullToUndefined, z.enum(values).optional());

const phone = optionalText(CONTACT_LIMITS.phone).refine((v) => v === undefined || E164.test(v), {
  message: 'Use the format + followed by the country code and number.',
});

const birthDate = z.preprocess(nullToUndefined, dateOnly.optional()).superRefine((value, ctx) => {
  if (value === undefined) return;
  if (value < '1900-01-01' || value > manilaDate()) {
    ctx.addIssue(issue([], 'out_of_range', 'Use a date from 1900-01-01 to today.'));
  }
});

const country = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim().toUpperCase() || undefined : nullToUndefined(v)),
  z
    .string()
    .regex(/^[A-Z]{2}$/, { message: 'Use a two-letter country code.' })
    .optional(),
);

const tags = z.preprocess(
  (v) => v ?? [],
  z
    .array(text(CONTACT_LIMITS.tag))
    .max(CONTACT_LIMITS.tags)
    .transform((list) => [...new Set(list)]),
);

export const ContactInputSchema = z.object({
  name: personName,
  email: optionalEmail,
  phone,
  jobTitle: optionalText(CONTACT_LIMITS.jobTitle),
  companyId: optionalObjectId,
  ownerId: optionalObjectId,
  lifecycle: z.preprocess((v) => v ?? 'LEAD', z.enum(LIFECYCLES)),
  source: optionalEnum(CONTACT_SOURCES),
  birthDate,
  gender: optionalEnum(GENDERS),
  city: optionalText(CONTACT_LIMITS.place),
  province: optionalText(CONTACT_LIMITS.place),
  country: country.transform((v) => v ?? 'PH'),
  tags,
});
export type ContactForm = z.output<typeof ContactInputSchema>;

export const CreateContactArgs = z.object({ input: ContactInputSchema });
export const UpdateContactArgs = z.object({
  id: objectId,
  expectedVersion,
  input: ContactInputSchema,
});
export const ArchiveContactArgs = z.object({ id: objectId, expectedVersion });
export const SetContactCompanyArgs = z.object({
  id: objectId,
  expectedVersion,
  companyId: optionalObjectId,
});
export const ContactArgs = z.object({ id: objectId });

const ContactFilterSchema = z.preprocess(
  (v) => v ?? {},
  z.object({
    q: z.preprocess(nullToUndefined, text(60, 2).optional()),
    ownerId: optionalObjectId,
    lifecycle: optionalEnum(LIFECYCLES),
    companyId: optionalObjectId,
    tag: z.preprocess(nullToUndefined, text(CONTACT_LIMITS.tag).optional()),
    archived: z.preprocess((v) => v ?? false, z.boolean()),
  }),
);
export const ContactsArgs = z.object({
  filter: ContactFilterSchema,
  sort: z.preprocess((v) => v ?? 'NAME_ASC', z.enum(LIST_SORTS)),
  cursor: z.preprocess(nullToUndefined, z.string().min(1).max(600).optional()),
  first: z.preprocess((v) => v ?? 20, z.number().int().min(1).max(50)),
});
export type ContactsInput = z.output<typeof ContactsArgs>;
