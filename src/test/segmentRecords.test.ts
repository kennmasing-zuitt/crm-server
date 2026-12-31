import { readFileSync } from 'node:fs';

import { buildSchema, isEnumType } from 'graphql';
import mongoose, { Types } from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';

import { readSchema } from '../compose/graph.js';
import { recordProviders } from '../compose/records.js';
import { RECORD_TYPES, type RecordRef } from '../core/ports.js';
import { ROLE_KEYS, scopeLetter } from '../mods/roles/table.js';
import { SegmentModel } from '../mods/segments/db/segment.model.js';
import { segmentsPort } from '../mods/segments/index.js';
import { timelinePort } from '../mods/timeline/index.js';
import { useTestApp } from './harness.js';
import { gqlAs, signedInAs } from './session.js';

// DECISIONS 16 (1A): SEGMENT is a RecordType, read through segmentsPort under segments:read.
const { app } = useTestApp();

const TIMELINE = `query ($ref: RecordRefInput!) {
  timeline(ref: $ref) { items { id kind } }
}`;

describe('SEGMENT in the record registry', () => {
  it('RecordType lists SEGMENT, and the SDL enum matches RECORD_TYPES exactly', () => {
    expect(RECORD_TYPES).toContain('SEGMENT');
    const type = buildSchema(readSchema()).getType('RecordType');
    expect(isEnumType(type)).toBe(true);
    const values = isEnumType(type) ? type.getValues().map((v) => v.name) : [];
    expect(values).toEqual([...RECORD_TYPES]);
  });

  it('the registry maps SEGMENT to segmentsPort; only CAMPAIGN has no provider', () => {
    expect(Object.keys(recordProviders)).toEqual([
      'CONTACT',
      'COMPANY',
      'DEAL',
      'ACTIVITY',
      'TICKET',
      'SEGMENT',
    ]);
    expect(recordProviders.SEGMENT).toBe(segmentsPort);
    expect(RECORD_TYPES.filter((type) => !recordProviders[type])).toEqual(['CAMPAIGN']);
  });

  it('every timeline kind subject in the generated contract is a RecordType', () => {
    const contract = JSON.parse(readFileSync('contract/timeline-kinds.json', 'utf8')) as {
      kinds: Array<{ kind: string; subject: string }>;
    };
    const outside = contract.kinds.filter(
      (k) => !(RECORD_TYPES as readonly string[]).includes(k.subject),
    );
    expect(outside.map((k) => k.kind)).toEqual([]);
    expect(contract.kinds.find((k) => k.kind === 'SEGMENT_CREATED')?.subject).toBe('SEGMENT');
  });
});

describe('a SEGMENT timeline', () => {
  const segment: RecordRef = { type: 'SEGMENT', id: '', title: 'Mga customer sa Cebu' };

  beforeAll(async () => {
    const doc = await SegmentModel.create({
      name: segment.title,
      rule: { op: 'AND', conditions: [{ field: 'PROVINCE', op: 'EQ', value: 'Cebu' }] },
      ownerId: new Types.ObjectId(),
    });
    segment.id = String(doc._id);
    const actor = { id: String(new Types.ObjectId()), name: 'Rafael Mendoza' };
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(() =>
        timelinePort.writerFor(actor, []).add(
          { kind: 'SEGMENT_CREATED', subject: segment, refs: [], summary: 'Segment created' },
          {
            session,
          },
        ),
      );
    } finally {
      await session.endSession();
    }
  });

  it('SEGMENT_CREATED is stored on the segment timeline', async () => {
    const latest = await timelinePort.latestFor({ type: 'SEGMENT', id: segment.id });
    expect(latest?.kind).toBe('SEGMENT_CREATED');
    expect(latest?.subject).toEqual(segment);
  });

  const withoutKey = ROLE_KEYS.filter((role) => !scopeLetter(role, 'segments:read'));

  it('the roles without segments:read are the sales roles and the support agent', () => {
    expect(withoutKey).toEqual(['SALES_MANAGER', 'SALES_REP', 'SUPPORT_AGENT']);
  });

  it.each(withoutKey)('%s reads an existing segment timeline as NOT_FOUND', async (role) => {
    const signedIn = await signedInAs(app(), role, {
      fields: role.startsWith('SALES') ? { team: 'NCR' } : {},
    });
    const res = await gqlAs(signedIn, TIMELINE, { ref: { type: 'SEGMENT', id: segment.id } });
    expect(res.code).toBe('NOT_FOUND');
    expect(res.data?.timeline ?? null).toBeNull();
  });
});
