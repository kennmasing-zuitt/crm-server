import type { Express } from 'express';
import { Types } from 'mongoose';

import { makeCompany } from '../../../test/factories/people.js';
import { signedInAs, type SignedIn } from '../../../test/session.js';
import type { RoleKey } from '../../roles/index.js';
import type { Company } from '../db/company.model.js';
import { companyTokens } from '../service/form.js';

export const COMPANY_FIELDS = `id name domain industry size city province phone owner { id name }
  lastActivityAt archived version createdAt updatedAt`;
export const COMPANIES = `query ($filter: CompanyFilter, $cursor: String, $first: Int) {
  companies(filter: $filter, cursor: $cursor, first: $first) {
    items { ${COMPANY_FIELDS} } total nextCursor } }`;
export const COMPANY = `query ($id: ID!) { company(id: $id) { ${COMPANY_FIELDS} } }`;
export const CREATE = `mutation ($input: CompanyInput!) { createCompany(input: $input) { ${COMPANY_FIELDS} } }`;
export const UPDATE = `mutation ($id: ID!, $v: Int!, $input: CompanyInput!) {
  updateCompany(id: $id, expectedVersion: $v, input: $input) { ${COMPANY_FIELDS} } }`;
export const ARCHIVE = `mutation ($id: ID!, $v: Int!) {
  archiveCompany(id: $id, expectedVersion: $v) { ${COMPANY_FIELDS} } }`;
export const SEARCH = `query ($q: String!) { search(q: $q, types: [COMPANY]) { id title subtitle } }`;
export const TIMELINE = `query ($id: ID!) { timeline(ref: { type: COMPANY, id: $id }) {
  items { kind summary meta { key value } } } }`;

export interface CompanyOut {
  id: string;
  name: string;
  domain: string | null;
  phone: string | null;
  city: string | null;
  owner: { id: string; name: string };
  archived: boolean;
  version: number;
}

export const companyInput = (n: number, extra: Record<string, unknown> = {}) => ({
  name: `Kubo Homes ${n} Development`,
  domain: `kubohomes${n}.com.ph`,
  industry: 'REAL_ESTATE',
  size: 'S_51_200',
  city: 'Malolos',
  province: 'Bulacan',
  phone: '+63447910000',
  ...extra,
});

/** Signed-in sales people: manager, rep, rep2 on team NCR; rep3 on team Cebu. */
export async function makeSales(app: Express) {
  const ncr = { fields: { team: 'NCR' } };
  return {
    manager: await signedInAs(app, 'SALES_MANAGER', ncr),
    rep: await signedInAs(app, 'SALES_REP', ncr),
    rep2: await signedInAs(app, 'SALES_REP', ncr),
    rep3: await signedInAs(app, 'SALES_REP', { fields: { team: 'Cebu' } }),
    as: (role: RoleKey): Promise<SignedIn> => signedInAs(app, role),
  };
}

/** A company owned by `ownerId`, with search tokens as the service writes them. */
export function companyOf(ownerId: string, fields: Partial<Company> = {}) {
  const base = { ownerId: new Types.ObjectId(ownerId), ...fields };
  const name = base.name ?? `Tibay Steel ${new Types.ObjectId().toHexString().slice(-6)}`;
  return makeCompany({ ...base, name, searchTokens: companyTokens(name, base.domain) });
}
