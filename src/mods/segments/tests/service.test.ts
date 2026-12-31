import { Types } from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';

import { makeCaller } from '../../../test/factories/callers.js';
import { makeSegment } from '../../../test/factories/service.js';
import { useTestDb } from '../../../test/harness.js';
import { fakeSeedContext } from '../../../test/contexts.js';
import type { TimelineEntryInput } from '../../../core/ports.js';
import { manilaInstant } from '../../../shared/time/manila.js';
import { SegmentModel } from '../db/segment.model.js';
import { segmentsPort } from '../index.js';
import { SEED_SEGMENTS, seed } from '../seed.js';
import { evaluate, previewSegment } from '../service/read.js';
import { createSegment, deleteSegment, updateSegment, type WriteCaller } from '../service/write.js';
import { addContact, fakeSegmentDeps } from './fakes.js';

useTestDb();

const NOW = manilaInstant('2026-12-15', '10:00');
const rule = {
  op: 'AND' as const,
  conditions: [{ field: 'PROVINCE' as const, op: 'EQ' as const, value: 'Iloilo' }],
  groups: [],
};

function marketer(used = new Set<string>()) {
  const { caller, principal } = makeCaller(['segments:read', 'segments:write']);
  const entries: TimelineEntryInput[] = [];
  const ctx: WriteCaller = {
    ...caller,
    timeline: { add: async (e) => (entries.push(e), e as never), addMany: async () => 0 },
  };
  return { ctx, principal, entries, deps: fakeSegmentDeps(NOW, used) };
}

beforeAll(async () => {
  await addContact({ province: 'Iloilo', name: { given: 'Zeny', family: 'Ybanez' } });
  await addContact({ province: 'Iloilo', name: { given: 'Arnel', family: 'Abad' }, email: null });
  await addContact({ province: 'Iloilo', archived: true });
  await addContact({ province: 'Cebu' });
});

describe('segments service', () => {
  it('createSegment counts now, stores the owner and writes SEGMENT_CREATED', async () => {
    const m = marketer();
    const made = await createSegment(m.ctx, { name: 'Iloilo contacts', rule }, m.deps);
    expect(made).toMatchObject({
      name: 'Iloilo contacts',
      lastCount: 2,
      lastEvaluatedAt: NOW,
      version: 1,
      owner: { id: m.principal.id },
    });
    expect(made.rule.conditions).toEqual([
      { field: 'PROVINCE', op: 'EQ', value: 'Iloilo', values: null, days: null },
    ]);
    expect(m.entries).toEqual([
      {
        kind: 'SEGMENT_CREATED',
        subject: { type: 'SEGMENT', id: made.id, title: 'Iloilo contacts' },
        refs: [],
        summary: 'Segment created with 2 contacts',
        meta: {},
      },
    ]);
  });

  it('a name taken in another case is VALIDATION_ERROR on input.name; a bad rule writes nothing', async () => {
    const m = marketer();
    await expect(
      createSegment(m.ctx, { name: 'ILOILO CONTACTS', rule }, m.deps),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      extra: { fields: [{ path: 'input.name', rule: 'taken' }] },
    });
    const bad = {
      op: 'AND' as const,
      conditions: [{ field: 'GENDER' as const, op: 'CONTAINS' as const, value: 'x' }],
      groups: [],
    };
    await expect(createSegment(m.ctx, { name: 'Broken', rule: bad }, m.deps)).rejects.toMatchObject(
      { code: 'SEGMENT_RULE_INVALID' },
    );
    expect(await SegmentModel.countDocuments({ name: 'Broken' })).toBe(0);
    expect(m.entries).toEqual([]);
  });

  it('previewSegment: count and the first matches by family name', async () => {
    const m = marketer();
    const preview = await previewSegment(m.ctx, rule, m.deps);
    expect(preview.count).toBe(2);
    expect(preview.sample.map((s) => s.title)).toEqual(['Arnel Abad', 'Zeny Ybanez']);
  });

  it('updateSegment checks the version; deleteSegment refuses while in use', async () => {
    const used = new Set<string>();
    const m = marketer(used);
    const s = await createSegment(m.ctx, { name: 'To change', rule }, m.deps);
    const changed = await updateSegment(
      m.ctx,
      {
        id: s.id,
        expectedVersion: 1,
        input: {
          name: 'Changed',
          rule: { ...rule, conditions: [{ field: 'PROVINCE', op: 'EQ', value: 'Cebu' }] },
        },
      },
      m.deps,
    );
    expect([changed.name, changed.version, changed.lastCount]).toEqual(['Changed', 2, 1]);
    await expect(
      updateSegment(
        m.ctx,
        { id: s.id, expectedVersion: 1, input: { name: 'Again', rule } },
        m.deps,
      ),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT', extra: { currentVersion: 2 } });
    used.add(s.id);
    await expect(
      deleteSegment(m.ctx, { id: s.id, expectedVersion: 2 }, m.deps),
    ).rejects.toMatchObject({ code: 'SEGMENT_IN_USE' });
    used.clear();
    await expect(
      deleteSegment(m.ctx, { id: s.id, expectedVersion: 1 }, m.deps),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    expect(await deleteSegment(m.ctx, { id: s.id, expectedVersion: 2 }, m.deps)).toBe(true);
    await expect(
      deleteSegment(m.ctx, { id: s.id, expectedVersion: 2 }, m.deps),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('evaluate: email-only ids for campaigns, but lastCount keeps the plain count', async () => {
    const m = marketer();
    const { id } = await makeSegment({ name: 'Eval Iloilo', rule });
    expect(await evaluate(id, { withEmail: true, limit: 10 }, m.deps)).toMatchObject({ total: 1 });
    expect((await SegmentModel.findById(id).lean())?.lastCount).toBe(2);
    expect(await evaluate(new Types.ObjectId().toString(), {}, m.deps)).toBeNull();
  });

  it('the port: canRead / describe under segments:read only', async () => {
    const { id } = await makeSegment({ name: 'Port check' });
    const reader = makeCaller(['segments:read']).caller;
    expect(await segmentsPort.canRead(reader, id)).toBe(true);
    expect(await segmentsPort.describe(reader, [id, 'bad'])).toEqual([{ id, title: 'Port check' }]);
    expect(await segmentsPort.canRead(makeCaller(['campaigns:read']).caller, id)).toBe(false);
  });
});

describe('segments seed', () => {
  it('writes the 4 demo segments with SEGMENT_CREATED once (idempotent)', async () => {
    const entries: TimelineEntryInput[] = [];
    const { ctx } = fakeSeedContext({
      now: NOW,
      timelineAs: () => ({
        add: async (e) => (entries.push(e), e as never),
        addMany: async () => 0,
      }),
    });
    await seed(ctx);
    await seed(ctx);
    const names = SEED_SEGMENTS.map((s) => s.name);
    expect(await SegmentModel.countDocuments({ name: { $in: names } })).toBe(4);
    expect(entries.map((e) => e.kind)).toEqual(Array(4).fill('SEGMENT_CREATED'));
  });
});
