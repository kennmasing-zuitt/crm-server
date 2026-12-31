import { Types } from 'mongoose';

import { type Company, CompanyModel } from '../../mods/companies/db/company.model.js';
import { type Contact, ContactModel } from '../../mods/contacts/db/contact.model.js';

// Factories insert straight through the models (src/test is exempt from the boundary rule).
// Every call is a distinct record: names, emails, phones and company names carry a counter, so
// a loop over roles never trips a unique index.

const GIVEN = ['Maria', 'Jose', 'Andrea', 'Paolo', 'Kristine', 'Ramon', 'Bea', 'Miguel'];
const FAMILY = ['Reyes', 'Santos', 'Cruz', 'Bautista', 'Garcia', 'Mendoza', 'Torres', 'Ramos'];
const CITIES = [
  ['Quezon City', 'Metro Manila'],
  ['Cebu City', 'Cebu'],
  ['Davao City', 'Davao del Sur'],
  ['Iloilo City', 'Iloilo'],
] as const;

let counter = 0;
const next = () => (counter += 1);
const pick = <T>(list: readonly T[], n: number): T => list[n % list.length] as T;

/** Inserts one contact (owner: a fresh id unless given). */
export async function makeContact(fields: Partial<Contact> = {}) {
  const n = next();
  const [city, province] = pick(CITIES, n);
  const given = pick(GIVEN, n);
  const family = pick(FAMILY, n);
  const doc = await ContactModel.create({
    name: { given, family },
    email: `${given}.${family}.${n}@example.ph`.toLowerCase(),
    phone: `+63917${String(1000000 + n).slice(-7)}`,
    jobTitle: 'Operations Manager',
    ownerId: new Types.ObjectId(),
    lifecycle: 'LEAD',
    source: 'REFERRAL',
    city,
    province,
    tags: [],
    searchTokens: [given.toLowerCase(), family.toLowerCase()],
    ...fields,
  });
  return { id: String(doc._id), doc };
}

/** Inserts one company (owner: a fresh id unless given). */
export async function makeCompany(fields: Partial<Company> = {}) {
  const n = next();
  const [city, province] = pick(CITIES, n);
  const name = `${pick(FAMILY, n)} Trading ${n} Inc.`;
  const doc = await CompanyModel.create({
    name,
    domain: `trading${n}.com.ph`,
    industry: 'RETAIL',
    size: 'S_11_50',
    city,
    province,
    ownerId: new Types.ObjectId(),
    searchTokens: name.toLowerCase().split(/\s+/),
    ...fields,
  });
  return { id: String(doc._id), doc };
}
