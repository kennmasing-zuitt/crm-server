import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import type { TimelineEntryInput } from '../../../core/ports.js';
import { makeCaller } from '../../../test/factories/callers.js';
import { fakeSeedContext } from '../../../test/contexts.js';
import { useTestDb } from '../../../test/harness.js';
import type { OutboundMessage } from '../../mail/index.js';
import { CampaignModel } from '../db/campaign.model.js';
import { SEED_CAMPAIGNS, seed } from '../seed.js';
import { createCampaign, listCampaigns, updateCampaign } from '../service/campaigns.js';
import type { CampaignDeps } from '../service/deps.js';
import { sendCampaign } from '../service/send.js';

useTestDb();

const NOW = new Date(Date.UTC(2026, 11, 15, 2));
const SEGMENT = new Types.ObjectId().toString();

function setup(total: number, withEmail = total) {
  const contacts = [...Array(Math.min(total, 6000))].map(() => new Types.ObjectId().toString());
  const mail: OutboundMessage[] = [];
  const entries: TimelineEntryInput[] = [];
  const deps: CampaignDeps = {
    segments: {
      canRead: async (_c, id) => id === SEGMENT,
      describe: async (_c, ids) =>
        ids.filter((id) => id === SEGMENT).map((id) => ({ id, title: 'Metro Manila customers' })),
      evaluate: async () => ({ total, contactIds: contacts.slice(0, 5001) }),
    },
    contacts: {
      emailsFor: async (ids) =>
        ids
          .slice(0, withEmail)
          .map((id, i) => ({ contactId: id, email: `c${i}@example.ph`, name: `Kliyente ${i}` })),
    },
    mail: {
      send: async (list) => (mail.push(...list), list.map(() => new Types.ObjectId().toString())),
    },
    now: () => NOW,
  };
  const { caller } = makeCaller(['campaigns:read', 'campaigns:write', 'campaigns:send']);
  const ctx = {
    ...caller,
    timeline: {
      add: async () => ({}) as never,
      addMany: async (list: readonly TimelineEntryInput[]) => (entries.push(...list), list.length),
    },
  };
  return { ctx, deps, mail, entries, contacts };
}

const draft = {
  name: 'Pasko promo',
  segmentId: SEGMENT,
  subject: 'Maligayang Pasko',
  bodyText: 'Our holiday rates are in.',
};

describe('campaigns', () => {
  it('create and update a DRAFT; the segment must exist; versions are checked', async () => {
    const s = setup(3);
    await expect(
      createCampaign(s.ctx, { ...draft, segmentId: new Types.ObjectId().toString() }, s.deps),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      extra: { fields: [{ path: 'input.segmentId' }] },
    });
    const c = await createCampaign(s.ctx, draft, s.deps);
    expect(c).toMatchObject({
      status: 'DRAFT',
      segmentName: 'Metro Manila customers',
      version: 1,
      recipientCount: null,
    });
    const u = await updateCampaign(
      s.ctx,
      { id: c.id, expectedVersion: 1, input: { ...draft, subject: 'Bagong alok' } },
      s.deps,
    );
    expect([u.subject, u.version]).toEqual(['Bagong alok', 2]);
    await expect(
      updateCampaign(s.ctx, { id: c.id, expectedVersion: 1, input: draft }, s.deps),
    ).rejects.toMatchObject({ code: 'VERSION_CONFLICT', extra: { currentVersion: 2 } });
  });

  it('send snapshots the recipients with an email: outbox + CAMPAIGN_SENT per recipient, then final', async () => {
    const s = setup(5, 3);
    const c = await createCampaign(s.ctx, draft, s.deps);
    const sent = await sendCampaign(s.ctx, { id: c.id, expectedVersion: 1 }, s.deps);
    expect(sent).toMatchObject({ status: 'QUEUED', recipientCount: 3, queuedAt: NOW, version: 2 });
    expect(s.mail.map((m) => [m.to, m.toContactId, m.source])).toEqual(
      s.contacts
        .slice(0, 3)
        .map((id, i) => [`c${i}@example.ph`, id, { kind: 'CAMPAIGN', id: c.id }]),
    );
    expect(s.entries).toHaveLength(3);
    expect(s.entries[0]).toMatchObject({
      kind: 'CAMPAIGN_SENT',
      subject: { type: 'CAMPAIGN', id: c.id, title: 'Pasko promo' },
      refs: [{ type: 'CONTACT', id: s.contacts[0], title: 'Kliyente 0' }],
    });
    await expect(
      sendCampaign(s.ctx, { id: c.id, expectedVersion: 2 }, s.deps),
    ).rejects.toMatchObject({ code: 'CAMPAIGN_STATE' });
    await expect(
      updateCampaign(s.ctx, { id: c.id, expectedVersion: 2, input: draft }, s.deps),
    ).rejects.toMatchObject({ code: 'CAMPAIGN_STATE' });
  });

  it('SEGMENT_EMPTY with no recipient; more than 5,000 is VALIDATION_ERROR on id; nothing is written', async () => {
    for (const [total, withEmail, code] of [
      [0, 0, 'SEGMENT_EMPTY'],
      [4, 0, 'SEGMENT_EMPTY'],
      [5001, 5001, 'VALIDATION_ERROR'],
    ] as const) {
      const s = setup(total, withEmail);
      const c = await createCampaign(
        s.ctx,
        { ...draft, name: `Case ${total}-${withEmail}` },
        s.deps,
      );
      const error = await sendCampaign(s.ctx, { id: c.id, expectedVersion: 1 }, s.deps).catch(
        (e: unknown) => e,
      );
      expect(error).toMatchObject({ code });
      if (code === 'VALIDATION_ERROR')
        expect(error).toMatchObject({ extra: { fields: [{ path: 'id', rule: 'too_big' }] } });
      expect((await CampaignModel.findById(c.id).lean())?.status).toBe('DRAFT');
      expect([s.mail.length, s.entries.length]).toEqual([0, 0]);
    }
  });

  it('exactly 5,000 recipients is allowed', async () => {
    const s = setup(5000);
    const c = await createCampaign(s.ctx, { ...draft, name: 'At the cap' }, s.deps);
    expect(
      (await sendCampaign(s.ctx, { id: c.id, expectedVersion: 1 }, s.deps)).recipientCount,
    ).toBe(5000);
  });

  it('two sends at once queue the campaign once', async () => {
    const s = setup(4);
    const c = await createCampaign(s.ctx, { ...draft, name: 'Race' }, s.deps);
    const results = await Promise.allSettled(
      [1, 2].map(() => sendCampaign(s.ctx, { id: c.id, expectedVersion: 1 }, s.deps)),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(s.mail).toHaveLength(4);
  });

  it('lists newest change first', async () => {
    const s = setup(1);
    const list = await listCampaigns(s.ctx, s.deps);
    const times = list.map((c) => c.updatedAt.getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });
});

describe('campaigns seed', () => {
  it('writes 3 campaigns (2 queued, 1 draft) once', async () => {
    await CampaignModel.deleteMany({});
    const { ctx } = fakeSeedContext({
      now: NOW,
      timelineAs: () => ({ add: async () => ({}) as never, addMany: async (l) => l.length }),
    });
    await seed(ctx);
    await seed(ctx);
    const rows = await CampaignModel.find().lean();
    expect(rows.map((r) => r.status).sort()).toEqual(['DRAFT', 'QUEUED', 'QUEUED']);
    expect(rows.map((r) => r.name).sort()).toEqual(SEED_CAMPAIGNS.map((c) => c.name).sort());
  });
});
