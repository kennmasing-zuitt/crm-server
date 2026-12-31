import { describe, expect, it } from 'vitest';

import { makeSegment } from '../../../test/factories/service.js';
import { useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs } from '../../../test/session.js';

// Over HTTP with the real registry. Contacts are slice-0 stubs on this branch, so a send finds no
// recipient (SEGMENT_EMPTY); the full send is covered with fake ports in service.test.ts.
const { app } = useTestApp();

const FIELDS =
  'id name segmentId segmentName subject bodyText status recipientCount queuedAt version';
const CREATE = `mutation ($input: CampaignInput!) { createCampaign(input: $input) { ${FIELDS} } }`;

describe('campaigns over GraphQL', () => {
  it('Marketing writes and sends; readers read; others are refused', async () => {
    const segment = await makeSegment({ name: 'HTTP campaign segment' });
    const marketing = await signedInAs(app(), 'MARKETING');
    const input = {
      name: 'Bagong Taon promo',
      segmentId: segment.id,
      subject: 'Happy New Year',
      bodyText: 'Rates for 2027 are out.',
    };
    const made = await gqlAs<{
      createCampaign: { id: string; segmentName: string; status: string };
    }>(marketing, CREATE, { input });
    expect(made.errors).toEqual([]);
    expect(made.data?.createCampaign).toMatchObject({
      segmentName: 'HTTP campaign segment',
      status: 'DRAFT',
    });
    const id = made.data!.createCampaign.id;
    const send = await gqlAs(
      marketing,
      'mutation ($id: ID!) { sendCampaign(id: $id, expectedVersion: 1) { id } }',
      { id },
    );
    expect(send.code).toBe('SEGMENT_EMPTY');
    for (const role of ['VIEWER', 'SUPPORT_ADMIN'] as const) {
      const who = await signedInAs(app(), role);
      const list = await gqlAs<{ campaigns: Array<{ id: string }> }>(who, '{ campaigns { id } }');
      expect(list.data?.campaigns.map((c) => c.id)).toContain(id);
      expect((await gqlAs(who, CREATE, { input: { ...input, name: `x ${role}` } })).code).toBe(
        'FORBIDDEN',
      );
      expect(
        (
          await gqlAs(
            who,
            'mutation ($id: ID!) { sendCampaign(id: $id, expectedVersion: 1) { id } }',
            { id },
          )
        ).code,
      ).toBe('FORBIDDEN');
    }
    for (const role of ['SUPPORT_AGENT', 'SALES_REP'] as const) {
      const who = await signedInAs(
        app(),
        role,
        role === 'SALES_REP' ? { fields: { team: 'NCR' } } : {},
      );
      expect((await gqlAs(who, '{ campaigns { id } }')).code).toBe('FORBIDDEN');
    }
  });

  it('a segment in use cannot be deleted; limits name the field; unknown id is NOT_FOUND', async () => {
    const segment = await makeSegment({ name: 'Used by a campaign' });
    const marketing = await signedInAs(app(), 'MARKETING');
    const input = { name: 'Holds the segment', segmentId: segment.id, subject: 'S', bodyText: 'B' };
    expect((await gqlAs(marketing, CREATE, { input })).errors).toEqual([]);
    const del = await gqlAs(
      marketing,
      'mutation ($id: ID!) { deleteSegment(id: $id, expectedVersion: 1) }',
      { id: segment.id },
    );
    expect(del.code).toBe('SEGMENT_IN_USE');
    const long = await gqlAs(marketing, CREATE, { input: { ...input, subject: 's'.repeat(161) } });
    expect(long.errors[0]?.extensions.fields).toEqual([
      { path: 'input.subject', rule: 'too_long', message: 'At most 160 characters.' },
    ]);
    expect(
      (await gqlAs(marketing, 'query { campaign(id: "64d0000000000000000000ab") { id } }')).code,
    ).toBe('NOT_FOUND');
    const free = await makeSegment({ name: 'Free segment' });
    expect(
      (
        await gqlAs(
          marketing,
          'mutation ($id: ID!) { deleteSegment(id: $id, expectedVersion: 1) }',
          { id: free.id },
        )
      ).errors,
    ).toEqual([]);
  });
});
