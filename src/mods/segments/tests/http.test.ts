import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';

import { displayName } from '../../../shared/person/name.js';
import { useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs } from '../../../test/session.js';

// Over HTTP with the real registry: guard, transaction and the SEGMENT timeline record provider.
const { app } = useTestApp();

const CREATE = `mutation ($input: SegmentInput!) { createSegment(input: $input) {
  id name version lastCount owner { id name } rule { op conditions { field op value values days } groups { op } } } }`;
const input = (name: string) => ({
  name,
  rule: { op: 'OR', conditions: [{ field: 'TAG', op: 'IN', values: ['vip', 'event'] }] },
});

describe('segments over GraphQL', () => {
  it('Marketing creates; the timeline of the segment shows SEGMENT_CREATED to readers', async () => {
    const marketing = await signedInAs(app(), 'MARKETING');
    const made = await gqlAs<{
      createSegment: {
        id: string;
        owner: { id: string; name: string };
        rule: { groups: unknown[] };
      };
    }>(marketing, CREATE, { input: input('VIP and event guests') });
    expect(made.errors).toEqual([]);
    const stored = await mongoose.connection
      .collection('users')
      .findOne({ _id: new mongoose.Types.ObjectId(marketing.user.id) });
    const ownerName = displayName(stored!.name);
    // The owner's real name through usersPort.refsOf (segments -> users edge, DECISIONS 19).
    expect(made.data?.createSegment.owner).toEqual({
      id: marketing.user.id,
      name: ownerName,
    });
    expect(made.data?.createSegment.rule.groups).toEqual([]);
    const id = made.data!.createSegment.id;
    const viewer = await signedInAs(app(), 'VIEWER');
    const timeline = await gqlAs<{
      timeline: { items: Array<{ kind: string; actorName: string }> };
    }>(
      viewer,
      'query ($ref: RecordRefInput!) { timeline(ref: $ref) { items { kind actorName } } }',
      { ref: { type: 'SEGMENT', id } },
    );
    expect(timeline.data?.timeline.items.map((i) => i.kind)).toEqual(['SEGMENT_CREATED']);
    const list = await gqlAs<{ segments: Array<{ id: string; owner: { name: string } }> }>(
      viewer,
      '{ segments { id name owner { name } } }',
    );
    expect(list.data?.segments.find((s) => s.id === id)?.owner.name).toBe(ownerName);
    const one = await gqlAs<{ segment: { id: string } }>(
      viewer,
      'query ($id: ID!) { segment(id: $id) { id } }',
      { id },
    );
    expect(one.data?.segment.id).toBe(id);
  });

  it('Viewer and Support Admin read but cannot write; a Support Agent cannot read', async () => {
    for (const role of ['VIEWER', 'SUPPORT_ADMIN'] as const) {
      const who = await signedInAs(app(), role);
      expect((await gqlAs(who, CREATE, { input: input(`Denied ${role}`) })).code).toBe('FORBIDDEN');
      const preview = await gqlAs<{ previewSegment: { count: number } }>(
        who,
        'query ($rule: SegmentRuleInput!) { previewSegment(rule: $rule) { count sample { id } } }',
        { rule: input('x').rule },
      );
      expect(preview.errors).toEqual([]);
    }
    const agent = await signedInAs(app(), 'SUPPORT_AGENT');
    expect((await gqlAs(agent, '{ segments { id } }')).code).toBe('FORBIDDEN');
  });

  it('limits and pairings: VALIDATION_ERROR names the field; SEGMENT_RULE_INVALID for a bad pairing', async () => {
    const marketing = await signedInAs(app(), 'MARKETING');
    const long = await gqlAs(marketing, CREATE, { input: { ...input('x'), name: 'n'.repeat(81) } });
    expect(long.errors[0]?.extensions.fields).toEqual([
      { path: 'input.name', rule: 'too_long', message: 'At most 80 characters.' },
    ]);
    const empty = await gqlAs(marketing, CREATE, {
      input: { name: 'Empty rule', rule: { op: 'AND', conditions: [] } },
    });
    expect(empty.code).toBe('SEGMENT_RULE_INVALID');
    const pairing = await gqlAs(marketing, CREATE, {
      input: {
        name: 'Bad pair',
        rule: { op: 'AND', conditions: [{ field: 'BIRTH_MONTH', op: 'CONTAINS', value: '1' }] },
      },
    });
    expect(pairing.code).toBe('SEGMENT_RULE_INVALID');
    const missing = await gqlAs(
      marketing,
      'query { segment(id: "64d0000000000000000000ab") { id } }',
    );
    expect(missing.code).toBe('NOT_FOUND');
  });
});
