// GraphQL documents for the contacts tests.
export const CONTACT_FIELDS = `
  id name { given middle family suffix display } email phone jobTitle companyId
  company { type id title } owner { id name } lifecycle source birthDate gender city province
  country tags masked lastActivityAt archived version createdAt updatedAt`;

export const CONTACTS = `query ($filter: ContactFilter, $cursor: String, $first: Int) {
  contacts(filter: $filter, cursor: $cursor, first: $first) {
    items { ${CONTACT_FIELDS} } total nextCursor } }`;
export const CONTACT = `query ($id: ID!) { contact(id: $id) { ${CONTACT_FIELDS} } }`;
export const CREATE = `mutation ($input: ContactInput!) { createContact(input: $input) { ${CONTACT_FIELDS} } }`;
export const UPDATE = `mutation ($id: ID!, $v: Int!, $input: ContactInput!) {
  updateContact(id: $id, expectedVersion: $v, input: $input) { ${CONTACT_FIELDS} } }`;
export const ARCHIVE = `mutation ($id: ID!, $v: Int!) {
  archiveContact(id: $id, expectedVersion: $v) { ${CONTACT_FIELDS} } }`;
export const SET_COMPANY = `mutation ($id: ID!, $v: Int!, $companyId: ID) {
  setContactCompany(id: $id, expectedVersion: $v, companyId: $companyId) { ${CONTACT_FIELDS} } }`;
export const SEARCH = `query ($q: String!, $types: [RecordType!]) {
  search(q: $q, types: $types) { type id title subtitle } }`;
export const TIMELINE = `query ($ref: RecordRefInput!) {
  timeline(ref: $ref) { items { kind summary subject { type id title } refs { type id title }
  meta { key value } } } }`;

export interface ContactOut {
  id: string;
  name: { given: string; family: string; display: string };
  email: string | null;
  phone: string | null;
  birthDate: string | null;
  jobTitle: string | null;
  companyId: string | null;
  company: { type: string; id: string; title: string } | null;
  owner: { id: string; name: string };
  lifecycle: string;
  country: string;
  tags: string[];
  masked: boolean;
  archived: boolean;
  version: number;
  lastActivityAt: string | null;
}

export interface TimelineOut {
  timeline: {
    items: {
      kind: string;
      summary: string;
      subject: { type: string; id: string; title: string } | null;
      refs: { type: string; id: string; title: string }[];
      meta: { key: string; value: string | null }[];
    }[];
  };
}

/** A valid contact form; `n` keeps the email distinct per call. */
export const contactInput = (n: number, extra: Record<string, unknown> = {}) => ({
  name: { given: 'Rowena', family: `Macaraeg ${n}` },
  email: `rowena.macaraeg${n}@tanglaw.com.ph`,
  phone: `+63917555${String(1000 + n).slice(-4)}`,
  jobTitle: 'Purchasing Officer',
  lifecycle: 'PROSPECT',
  source: 'REFERRAL',
  birthDate: '1988-03-14',
  gender: 'FEMALE',
  city: 'Quezon City',
  province: 'Metro Manila',
  tags: ['vip'],
  ...extra,
});
