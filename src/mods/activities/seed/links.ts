import { readFileSync } from 'node:fs';

import { z } from 'zod';

// links.json mirrors the seeded records activities link to (s-people's companies and contacts,
// s-pipeline's deals): their seed numbers, titles, owners and relations. Activities may not import
// those modules, and the seed must title every timeline ref, so the relations are fixed data here.
// The seed checks the deal titles against dealsPort before writing (drift fails loudly).

const Owner = z.enum(['rep', 'rep2', 'rep3', 'manager']);
const Links = z.object({
  companies: z.array(z.tuple([z.number().int(), z.string(), Owner])).length(40),
  contacts: z
    .array(z.tuple([z.number().int(), z.string(), z.number().int().nullable(), Owner]))
    .length(120),
  deals: z
    .array(
      z.tuple([
        z.number().int(),
        z.string(),
        z.number().int(),
        z.array(z.number().int()),
        Owner,
        z.string(),
        /** createdDaysAgo */ z.number().int().min(0),
        /** days ago of the deal's lastActivityAt (closedAt for WON/LOST) */ z
          .number()
          .int()
          .min(0),
        /** Manila time of that instant */ z.string().regex(/^\d{2}:\d{2}$/),
      ]),
    )
    .length(60),
});

export type OwnerLocal = z.infer<typeof Owner>;
export interface SeedCompany {
  n: number;
  name: string;
  owner: OwnerLocal;
}
export interface SeedContact {
  n: number;
  name: string;
  companyN: number | null;
  owner: OwnerLocal;
}
export interface SeedDeal {
  n: number;
  title: string;
  companyN: number;
  contactNs: number[];
  owner: OwnerLocal;
  createdDaysAgo: number;
  touchDaysAgo: number;
  touchTime: string;
}
export interface SeedLinks {
  companies: SeedCompany[];
  contacts: SeedContact[];
  deals: SeedDeal[];
}

/** Read lazily (seed runs only): the built server never touches the JSON file. */
export function loadSeedLinks(): SeedLinks {
  const raw = JSON.parse(readFileSync(new URL('./links.json', import.meta.url), 'utf8')) as unknown;
  const data = Links.parse(raw);
  return {
    companies: data.companies.map(([n, name, owner]) => ({ n, name, owner })),
    contacts: data.contacts.map(([n, name, companyN, owner]) => ({ n, name, companyN, owner })),
    deals: data.deals.map(([n, title, companyN, contactNs, owner, , created, touch, time]) => ({
      n,
      title,
      companyN,
      contactNs,
      owner,
      createdDaysAgo: created,
      touchDaysAgo: touch,
      touchTime: time,
    })),
  };
}
