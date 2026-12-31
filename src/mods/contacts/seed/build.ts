import { DAY_MS } from '../../../shared/time/manila.js';
import { foldText, SEED_COMPANIES } from '../../companies/index.js';
import { FAMILY, GIVEN, HOME_CITIES, JOB_TITLES, TAGS } from './people.js';

const LIFECYCLE = [
  'LEAD',
  'LEAD',
  'LEAD',
  'PROSPECT',
  'PROSPECT',
  'PROSPECT',
  'CUSTOMER',
  'CUSTOMER',
  'CUSTOMER',
  'CHURNED',
] as const;
const SOURCES = ['WEB', 'REFERRAL', 'EVENT', 'OUTBOUND', 'OTHER'] as const;
/** Independents and the cross-owned contacts rotate over the four sales owners. */
const OWNERS = ['rep', 'rep2', 'rep3', 'manager'] as const;
export const SEED_CONTACT_COUNT = 120;
const WITH_COMPANY = 110;

const slug = (value: string) => foldText(value).replace(/[^a-z]/g, '');

export interface SeedContact {
  n: number;
  given: string;
  family: string;
  gender: string;
  email?: string;
  phone?: string;
  jobTitle: string;
  companyN?: number;
  owner: string;
  lifecycle: (typeof LIFECYCLE)[number];
  source: (typeof SOURCES)[number];
  birthDate?: string;
  city: string;
  province: string;
  tags: string[];
  daysAgo: number;
}

/**
 * Contact `n` (1-based) of the 120: contacts 1-110 work at company ((n-1) % 40) + 1, owned by the
 * company's owner except every 9th (owned by another rep, so scope tests see a company they
 * cannot read); 111-120 are independents. Every value is a pure function of n.
 */
export function seedContact(n: number): SeedContact {
  const i = n - 1;
  const [given, gender] = GIVEN[(i * 7) % GIVEN.length]!;
  const family = FAMILY[(i * 11) % FAMILY.length]!;
  const company = i < WITH_COMPANY ? SEED_COMPANIES[i % SEED_COMPANIES.length] : undefined;
  const crossOwned = n % 9 === 0;
  const ownerIndex = company ? OWNERS.indexOf(company.owner as (typeof OWNERS)[number]) : -1;
  const owner = !company
    ? OWNERS[i % OWNERS.length]!
    : crossOwned
      ? OWNERS[(ownerIndex + 1 + (i % 3)) % OWNERS.length]!
      : company.owner;
  const [homeCity, homeProvince] = HOME_CITIES[i % HOME_CITIES.length]!;
  const domain = company?.domain ?? 'gmail.com';
  const year = 1962 + ((i * 7) % 38);
  const month = String(((i * 5) % 12) + 1).padStart(2, '0');
  const day = String(((i * 3) % 28) + 1).padStart(2, '0');
  return {
    n,
    given,
    family,
    gender,
    email: n % 15 === 0 ? undefined : `${slug(given)}.${slug(family)}@${domain}`,
    phone: n % 13 === 0 ? undefined : `+639${String(170_000_000 + i * 79_193).slice(-9)}`,
    jobTitle: JOB_TITLES[i % JOB_TITLES.length]!,
    companyN: company?.n,
    owner,
    lifecycle: LIFECYCLE[i % LIFECYCLE.length]!,
    source: SOURCES[i % SOURCES.length]!,
    birthDate: n % 6 === 0 ? undefined : `${year}-${month}-${day}`,
    city: company?.city ?? homeCity,
    province: company?.province ?? homeProvince,
    tags: TAGS.filter((_, t) => (n >> t) % 3 === 0).slice(0, 3),
    daysAgo: 200 - Math.floor(i * 1.5),
  };
}

export const SEED_CONTACTS: readonly SeedContact[] = Array.from(
  { length: SEED_CONTACT_COUNT },
  (_, i) => seedContact(i + 1),
);

export const createdAtOf = (contact: SeedContact, now: Date) =>
  new Date(now.getTime() - contact.daysAgo * DAY_MS);
