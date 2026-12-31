import { z } from 'zod';

import {
  objectId,
  optionalObjectId,
  optionalText,
  text,
} from '../../../shared/validation/fields.js';
import { COMPANY_LIMITS, COMPANY_SIZES, INDUSTRIES } from '../db/company.model.js';
import { LIST_SORTS } from '../service/listSort.js';

const E164 = /^\+[1-9]\d{6,14}$/;
const DOMAIN = /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const nullToUndefined = (v: unknown) => (v === null ? undefined : v);
const optionalEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.preprocess(nullToUndefined, z.enum(values).optional());

const domain = z.preprocess(
  (v) => (typeof v === 'string' ? v.toLowerCase() : v),
  optionalText(COMPANY_LIMITS.domain).refine((v) => v === undefined || DOMAIN.test(v), {
    message: 'Enter a bare host such as example.com.ph.',
  }),
);

const phone = optionalText(COMPANY_LIMITS.phone).refine((v) => v === undefined || E164.test(v), {
  message: 'Use the format + followed by the country code and number.',
});

export const CompanyInputSchema = z.object({
  name: text(COMPANY_LIMITS.name),
  domain,
  industry: optionalEnum(INDUSTRIES),
  size: optionalEnum(COMPANY_SIZES),
  city: optionalText(COMPANY_LIMITS.place),
  province: optionalText(COMPANY_LIMITS.place),
  phone,
  ownerId: optionalObjectId,
});
export type CompanyForm = z.output<typeof CompanyInputSchema>;

export const CreateCompanyArgs = z.object({ input: CompanyInputSchema });
export const UpdateCompanyArgs = z.object({
  id: objectId,
  expectedVersion: z.number().int().min(1),
  input: CompanyInputSchema,
});
export const ArchiveCompanyArgs = z.object({
  id: objectId,
  expectedVersion: z.number().int().min(1),
});
export const CompanyArgs = z.object({ id: objectId });

const CompanyFilterSchema = z.preprocess(
  (v) => v ?? {},
  z.object({
    q: z.preprocess(nullToUndefined, text(60, 2).optional()),
    ownerId: optionalObjectId,
    industry: optionalEnum(INDUSTRIES),
    size: optionalEnum(COMPANY_SIZES),
    archived: z.preprocess((v) => v ?? false, z.boolean()),
  }),
);
export const CompaniesArgs = z.object({
  filter: CompanyFilterSchema,
  sort: z.preprocess((v) => v ?? 'NAME_ASC', z.enum(LIST_SORTS)),
  cursor: z.preprocess(nullToUndefined, z.string().min(1).max(400).optional()),
  first: z.preprocess((v) => v ?? 20, z.number().int().min(1).max(50)),
});
export type CompaniesInput = z.output<typeof CompaniesArgs>;
