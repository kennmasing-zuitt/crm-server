import { readFileSync } from 'node:fs';

import { buildSchema, type GraphQLEnumType } from 'graphql';
import { Types } from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';

import { useTestDb } from '../../../test/harness.js';
import { manilaInstant } from '../../../shared/time/manila.js';
import { compileRule, type Condition, type Rule } from '../service/compile.js';
import { COMPANY_SIZE_VALUES, FIELD_SPECS, INDUSTRY_VALUES } from '../service/fields.js';
import { addCompany, addContact, companyIdsWhere, segmentQuery } from './fakes.js';

useTestDb();

const NOW = manilaInstant('2026-12-15', '10:00');
const one = (c: Condition, op: 'AND' | 'OR' = 'AND'): Rule => ({ op, conditions: [c], groups: [] });
const ids: Record<string, string> = {};

async function match(rule: Rule): Promise<string[]> {
  const filter = await compileRule(rule, NOW, companyIdsWhere);
  const { ids: found } = await segmentQuery(filter, { limit: 100 });
  return Object.entries(ids)
    .filter(([, id]) => found.includes(id))
    .map(([k]) => k)
    .sort();
}

beforeAll(async () => {
  const retail = await addCompany({ industry: 'RETAIL', size: 'S_11_50' });
  const bpo = await addCompany({ industry: 'BPO' });
  const blank = await addCompany({});
  ids.ana = await addContact({
    lifecycle: 'CUSTOMER',
    province: 'Metro Manila',
    city: 'Quezon City',
    jobTitle: 'Store Manager',
    tags: ['vip'],
    birthDate: '1990-03-14',
    gender: 'FEMALE',
    source: 'WEB',
    companyId: retail,
    lastActivityAt: manilaInstant('2026-12-10', '09:00'),
  });
  ids.ben = await addContact({
    lifecycle: 'LEAD',
    province: 'Cebu',
    city: 'Cebu City',
    jobTitle: 'Owner (a.k.a. boss)',
    tags: ['event', 'vip'],
    birthDate: '1985-11-02',
    companyId: bpo,
    createdAt: manilaInstant('2026-11-30', '23:30'),
  });
  ids.cora = await addContact({
    lifecycle: 'PROSPECT',
    province: 'metro manila',
    city: '.*',
    tags: [],
    companyId: blank,
    lastActivityAt: manilaInstant('2026-10-01', '09:00'),
  });
  ids.dan = await addContact({ lifecycle: 'CHURNED', email: null });
  ids.gone = await addContact({ lifecycle: 'CUSTOMER', province: 'Metro Manila', archived: true });
});

describe('compileRule over real contacts', () => {
  it('enum fields: EQ, NEQ (set and different), IN, IS_EMPTY', async () => {
    expect(await match(one({ field: 'LIFECYCLE', op: 'EQ', value: 'CUSTOMER' }))).toEqual(['ana']);
    expect(await match(one({ field: 'SOURCE', op: 'NEQ', value: 'REFERRAL' }))).toEqual(['ana']);
    expect(
      await match(one({ field: 'LIFECYCLE', op: 'IN', values: ['LEAD', 'PROSPECT'] })),
    ).toEqual(['ben', 'cora']);
    expect(await match(one({ field: 'GENDER', op: 'IS_EMPTY' }))).toEqual(['ben', 'cora', 'dan']);
  });

  it('text fields match case-insensitively and literally (no regex from input)', async () => {
    expect(await match(one({ field: 'PROVINCE', op: 'EQ', value: 'METRO MANILA' }))).toEqual([
      'ana',
      'cora',
    ]);
    expect(await match(one({ field: 'CITY', op: 'CONTAINS', value: 'city' }))).toEqual([
      'ana',
      'ben',
    ]);
    expect(await match(one({ field: 'CITY', op: 'EQ', value: '.*' }))).toEqual(['cora']);
    expect(await match(one({ field: 'CITY', op: 'CONTAINS', value: '.' }))).toEqual(['cora']);
    expect(await match(one({ field: 'JOB_TITLE', op: 'CONTAINS', value: '(a.k.a.' }))).toEqual([
      'ben',
    ]);
    expect(await match(one({ field: 'PROVINCE', op: 'NEQ', value: 'cebu' }))).toEqual([
      'ana',
      'cora',
    ]);
    expect(await match(one({ field: 'PROVINCE', op: 'IN', values: ['Cebu', 'Davao'] }))).toEqual([
      'ben',
    ]);
  });

  it('tags, birth month and dates (Manila days)', async () => {
    expect(await match(one({ field: 'TAG', op: 'EQ', value: 'vip' }))).toEqual(['ana', 'ben']);
    expect(await match(one({ field: 'TAG', op: 'NEQ', value: 'event' }))).toEqual([
      'ana',
      'cora',
      'dan',
    ]);
    expect(await match(one({ field: 'TAG', op: 'IS_EMPTY' }))).toEqual(['cora', 'dan']);
    expect(await match(one({ field: 'BIRTH_MONTH', op: 'EQ', value: '3' }))).toEqual(['ana']);
    expect(await match(one({ field: 'BIRTH_MONTH', op: 'IN', values: ['3', '11'] }))).toEqual([
      'ana',
      'ben',
    ]);
    expect(await match(one({ field: 'CREATED_AT', op: 'AFTER', value: '2026-11-29' }))).toEqual([
      'ben',
    ]);
    expect(await match(one({ field: 'CREATED_AT', op: 'AFTER', value: '2026-11-30' }))).toEqual([]);
    expect(
      await match(one({ field: 'LAST_ACTIVITY_AT', op: 'BEFORE', value: '2026-12-10' })),
    ).toEqual(['cora']);
    expect(await match(one({ field: 'LAST_ACTIVITY_AT', op: 'WITHIN_DAYS', days: 30 }))).toEqual([
      'ana',
    ]);
    expect(await match(one({ field: 'LAST_ACTIVITY_AT', op: 'IS_EMPTY' }))).toEqual(['ben', 'dan']);
  });

  it('company fields resolve to company ids first; IS_EMPTY includes contacts with no company', async () => {
    expect(await match(one({ field: 'COMPANY_INDUSTRY', op: 'EQ', value: 'RETAIL' }))).toEqual([
      'ana',
    ]);
    expect(await match(one({ field: 'COMPANY_INDUSTRY', op: 'NEQ', value: 'RETAIL' }))).toEqual([
      'ben',
    ]);
    expect(await match(one({ field: 'COMPANY_SIZE', op: 'IS_EMPTY' }))).toEqual([
      'ben',
      'cora',
      'dan',
    ]);
  });

  it('combines conditions and groups with AND / OR (depth 2)', async () => {
    const rule: Rule = {
      op: 'AND',
      conditions: [{ field: 'TAG', op: 'EQ', value: 'vip' }],
      groups: [
        {
          op: 'OR',
          conditions: [
            { field: 'LIFECYCLE', op: 'EQ', value: 'LEAD' },
            { field: 'BIRTH_MONTH', op: 'EQ', value: '3' },
          ],
        },
      ],
    };
    expect(await match(rule)).toEqual(['ana', 'ben']);
    expect(
      await match({
        ...rule,
        op: 'OR',
        conditions: [{ field: 'LIFECYCLE', op: 'EQ', value: 'CHURNED' }],
      }),
    ).toEqual(['ana', 'ben', 'dan']);
  });
});

describe('compileRule refuses what the whitelist does not allow (SEGMENT_RULE_INVALID)', () => {
  const refused = (rule: Rule, message: string) =>
    expect(compileRule(rule, NOW, companyIdsWhere)).rejects.toMatchObject({
      code: 'SEGMENT_RULE_INVALID',
      message,
    });

  it('names the broken condition', async () => {
    await refused(
      { op: 'AND', conditions: [], groups: [] },
      'A rule needs at least one condition.',
    );
    await refused(
      one({ field: 'GENDER', op: 'CONTAINS', value: 'F' }),
      'Condition 1: Gender cannot use "contains".',
    );
    await refused(
      one({ field: 'CREATED_AT', op: 'EQ', value: '2026-01-01' }),
      'Condition 1: Created cannot use "is".',
    );
    await refused(
      one({ field: 'LIFECYCLE', op: 'EQ', value: 'VIP' }),
      'Condition 1: "VIP" is not a lifecycle.',
    );
    await refused(
      one({ field: 'BIRTH_MONTH', op: 'EQ', value: '13' }),
      'Condition 1: "13" is not a birth month.',
    );
    await refused(
      one({ field: 'CREATED_AT', op: 'BEFORE', value: '2026-02-30' }),
      'Condition 1: Created before needs a date (YYYY-MM-DD).',
    );
    await refused(
      one({ field: 'TAG', op: 'IN', value: 'vip' }),
      'Condition 1: Tag is any of needs values.',
    );
    await refused(
      one({ field: 'TAG', op: 'IS_EMPTY', value: 'vip' }),
      'Condition 1: Tag is empty takes no value.',
    );
    await refused(
      {
        op: 'AND',
        conditions: [],
        groups: [{ op: 'OR', conditions: [{ field: 'CITY', op: 'WITHIN_DAYS', days: 3 }] }],
      },
      'Group 1, condition 1: City cannot use "within the last days".',
    );
  });

  it('emits only the plain form segmentQuery accepts, for every field and operator', async () => {
    // The contract contactsPort.segmentQuery enforces: known paths, plain operators, string $regex
    // with at most the i option, $and/$or; no RegExp objects, $where, $expr or dotted paths.
    const PATHS = new Set([
      'lifecycle',
      'source',
      'city',
      'province',
      'tags',
      'jobTitle',
      'gender',
      'birthDate',
      'companyId',
      'createdAt',
      'lastActivityAt',
    ]);
    const OPS = new Set([
      '$eq',
      '$ne',
      '$in',
      '$nin',
      '$lt',
      '$gte',
      '$exists',
      '$regex',
      '$options',
      '$not',
    ]);
    const conditions: Condition[] = Object.entries(FIELD_SPECS).flatMap(([field, spec]) =>
      spec.ops.map((op): Condition => {
        const sample = spec.values?.[0] ?? (spec.kind === 'date' ? '2026-01-01' : '$where.*');
        const base = { field: field as Condition['field'], op };
        return op === 'IN'
          ? { ...base, values: [sample] }
          : op === 'WITHIN_DAYS'
            ? { ...base, days: 7 }
            : op === 'IS_EMPTY'
              ? base
              : { ...base, value: sample };
      }),
    );
    const filter = await compileRule(
      {
        op: 'OR',
        conditions: conditions.slice(0, 20),
        groups: [{ op: 'AND', conditions: conditions.slice(20, 40) }],
      },
      NOW,
      companyIdsWhere,
    );
    const bad: string[] = [];
    const walk = (v: unknown, inField: boolean) => {
      if (v instanceof RegExp) bad.push('RegExp');
      if (!v || typeof v !== 'object' || v instanceof Date || v instanceof Types.ObjectId) return;
      if (Array.isArray(v)) return v.forEach((x) => walk(x, inField));
      for (const [k, inner] of Object.entries(v)) {
        if (k === '$and' || k === '$or') walk(inner, false);
        else if (!inField && PATHS.has(k)) walk(inner, true);
        else if (inField && OPS.has(k)) walk(inner, true);
        else bad.push(k);
      }
    };
    walk(filter, false);
    expect(conditions.length).toBeGreaterThan(20);
    expect(bad).toEqual([]);
  });
});

describe('the whitelist matches the contract', () => {
  it('company literals equal the Industry / CompanySize SDL enums; every SegmentField has a spec', () => {
    const schema = buildSchema(readFileSync('schema.graphql', 'utf8'));
    const values = (name: string) =>
      (schema.getType(name) as GraphQLEnumType).getValues().map((v) => v.name);
    expect([...INDUSTRY_VALUES]).toEqual(values('Industry'));
    expect([...COMPANY_SIZE_VALUES]).toEqual(values('CompanySize'));
    expect(Object.keys(FIELD_SPECS).sort()).toEqual(values('SegmentField').sort());
  });
});
