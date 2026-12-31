import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import { indexesOf } from '../../../test/factories/indexes.js';
import { makeActivity, makeTask } from '../../../test/factories/pipeline.js';
import { useTestDb } from '../../../test/harness.js';
import { ActivityModel } from '../db/activity.model.js';

useTestDb();

describe('activities model', () => {
  it('has the plan C indexes', async () => {
    expect((await indexesOf(ActivityModel)).map((i) => i.key)).toEqual(
      expect.arrayContaining([
        'links.contactIds,occurredAt',
        'links.dealId',
        'links.companyId',
        'links.ticketId',
        'assigneeId,doneAt,dueOn',
      ]),
    );
  });

  it('needs at least one link', async () => {
    await expect(makeActivity({ links: { contactIds: [] } })).rejects.toThrow(
      /At least one linked record/,
    );
    await expect(
      makeActivity({ links: { contactIds: [], dealId: new Types.ObjectId() } }),
    ).resolves.toMatchObject({});
  });

  it('keeps kind-specific fields on their kind only', async () => {
    await expect(makeActivity({ kind: 'NOTE' })).rejects.toThrow(/direction is only kept/);
    await expect(makeActivity({ kind: 'EMAIL', callOutcome: 'BUSY' })).rejects.toThrow(
      /callOutcome is only kept for CALL/,
    );
    await expect(makeActivity({ dueOn: '2026-12-30' })).rejects.toThrow(/dueOn is only kept/);
  });

  it('a task needs a due date and an assignee', async () => {
    await expect(makeTask({ dueOn: undefined })).rejects.toThrow(/A task needs dueOn/);
    await expect(makeTask({ assigneeId: undefined })).rejects.toThrow(/A task needs dueOn/);
    const { doc } = await makeTask();
    expect(doc.doneAt).toBeUndefined();
  });

  it('refuses a long subject, a long call and more than 10 contacts', async () => {
    await expect(makeActivity({ subject: 'x'.repeat(161) })).rejects.toThrow(/subject/);
    await expect(makeActivity({ durationMin: 1441 })).rejects.toThrow(/durationMin/);
    const contactIds = Array.from({ length: 11 }, () => new Types.ObjectId());
    await expect(makeActivity({ links: { contactIds } })).rejects.toThrow(/At most 10 contacts/);
  });
});
