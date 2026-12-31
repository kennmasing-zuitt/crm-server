import { CONTACT_SOURCES, GENDERS, LIFECYCLES } from '../../contacts/index.js';
import type { SEGMENT_FIELDS, SEGMENT_OPS } from '../db/segment.model.js';

export type SegmentField = (typeof SEGMENT_FIELDS)[number];
export type SegmentOp = (typeof SEGMENT_OPS)[number];

/** Industry and CompanySize literals (companies.graphql); a test pins them to the SDL. */
export const INDUSTRY_VALUES = [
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
export const COMPANY_SIZE_VALUES = [
  'S_1_10',
  'S_11_50',
  'S_51_200',
  'S_201_1000',
  'S_1000_PLUS',
] as const;
export const MONTHS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'] as const;

type Kind = 'enum' | 'text' | 'tag' | 'month' | 'date' | 'company';

export interface FieldSpec {
  kind: Kind;
  label: string;
  /** Contact document path (company fields: the company field name). */
  path: string;
  ops: readonly SegmentOp[];
  /** Allowed literals for enum, month and company fields. */
  values?: readonly string[];
}

const ENUM_OPS = ['EQ', 'NEQ', 'IN', 'IS_EMPTY'] as const;
const TEXT_OPS = ['EQ', 'NEQ', 'IN', 'CONTAINS', 'IS_EMPTY'] as const;
const DATE_OPS = ['BEFORE', 'AFTER', 'WITHIN_DAYS', 'IS_EMPTY'] as const;

/**
 * The whitelist (plan C section 6): each SegmentField, the contact path it reads and the
 * operators it takes. Nothing outside this table reaches a filter.
 */
export const FIELD_SPECS: Record<SegmentField, FieldSpec> = {
  LIFECYCLE: {
    kind: 'enum',
    label: 'Lifecycle',
    path: 'lifecycle',
    ops: ENUM_OPS,
    values: LIFECYCLES,
  },
  SOURCE: { kind: 'enum', label: 'Source', path: 'source', ops: ENUM_OPS, values: CONTACT_SOURCES },
  GENDER: { kind: 'enum', label: 'Gender', path: 'gender', ops: ENUM_OPS, values: GENDERS },
  CITY: { kind: 'text', label: 'City', path: 'city', ops: TEXT_OPS },
  PROVINCE: { kind: 'text', label: 'Province', path: 'province', ops: TEXT_OPS },
  JOB_TITLE: { kind: 'text', label: 'Job title', path: 'jobTitle', ops: TEXT_OPS },
  TAG: { kind: 'tag', label: 'Tag', path: 'tags', ops: ENUM_OPS },
  BIRTH_MONTH: {
    kind: 'month',
    label: 'Birth month',
    path: 'birthDate',
    ops: ENUM_OPS,
    values: MONTHS,
  },
  COMPANY_INDUSTRY: {
    kind: 'company',
    label: 'Company industry',
    path: 'industry',
    ops: ENUM_OPS,
    values: INDUSTRY_VALUES,
  },
  COMPANY_SIZE: {
    kind: 'company',
    label: 'Company size',
    path: 'size',
    ops: ENUM_OPS,
    values: COMPANY_SIZE_VALUES,
  },
  CREATED_AT: { kind: 'date', label: 'Created', path: 'createdAt', ops: DATE_OPS },
  LAST_ACTIVITY_AT: { kind: 'date', label: 'Last activity', path: 'lastActivityAt', ops: DATE_OPS },
};

export const OP_LABELS: Record<SegmentOp, string> = {
  EQ: 'is',
  NEQ: 'is not',
  IN: 'is any of',
  CONTAINS: 'contains',
  BEFORE: 'before',
  AFTER: 'after',
  WITHIN_DAYS: 'within the last days',
  IS_EMPTY: 'is empty',
};
