import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import { makeCaller } from '../../../test/factories/callers.js';
import { makeActivity, makeTask } from '../../../test/factories/pipeline.js';
import { useTestDb } from '../../../test/harness.js';
import { activitiesPort } from '../index.js';

useTestDb();

const oid = (id: string) => new Types.ObjectId(id);

describe('activitiesPort with data', () => {
  it('canRead: owner, assignee of a task, team; never outside the scope', async () => {
    const owner = makeCaller(['activities:read'], 'OWN');
    const assignee = makeCaller(['activities:read'], 'OWN');
    const stranger = makeCaller(['activities:read'], 'OWN');
    const all = makeCaller(['activities:read']);
    const { id: noteId } = await makeActivity({ ownerId: oid(owner.principal.id) });
    const { id: taskId } = await makeTask({
      ownerId: oid(owner.principal.id),
      assigneeId: oid(assignee.principal.id),
    });
    expect(await activitiesPort.canRead(owner.caller, noteId)).toBe(true);
    expect(await activitiesPort.canRead(assignee.caller, noteId)).toBe(false);
    expect(await activitiesPort.canRead(assignee.caller, taskId)).toBe(true);
    expect(await activitiesPort.canRead(stranger.caller, taskId)).toBe(false);
    expect(await activitiesPort.canRead(all.caller, noteId)).toBe(true);
    const team = makeCaller(['activities:read'], 'TEAM');
    team.caller.teamMemberIds = async () => [team.principal.id, owner.principal.id];
    expect(await activitiesPort.canRead(team.caller, noteId)).toBe(true);
  });

  it('describe: readable ids in input order, subject as title (cut to 120), others left out', async () => {
    const me = makeCaller(['activities:read'], 'OWN');
    const long = 'Q'.repeat(160);
    const a = await makeActivity({ ownerId: oid(me.principal.id), subject: 'Alpha' });
    const b = await makeActivity({ ownerId: oid(me.principal.id), subject: long });
    const other = await makeActivity({ subject: 'Not mine' });
    const rows = await activitiesPort.describe(me.caller, [b.id, other.id, 'bad', a.id, b.id]);
    expect(rows.map((r) => r.id)).toEqual([b.id, a.id]);
    expect(rows[0]?.title).toHaveLength(120);
    expect(rows[1]?.title).toBe('Alpha');
  });

  it('threadFor: the newest `limit` linked activities I may read, oldest first', async () => {
    const me = makeCaller(['activities:read'], 'OWN');
    const contactId = new Types.ObjectId();
    const links = { contactIds: [contactId] };
    for (let h = 1; h <= 4; h += 1) {
      await makeActivity({
        ownerId: oid(me.principal.id),
        subject: `call ${h}`,
        body: `notes ${h}`,
        occurredAt: new Date(Date.UTC(2026, 11, 20, h)),
        links,
      });
    }
    await makeActivity({
      subject: 'someone else',
      occurredAt: new Date(Date.UTC(2026, 11, 21)),
      links,
    });
    const ref = { type: 'CONTACT' as const, id: String(contactId) };
    const thread = await activitiesPort.threadFor(me.caller, ref, 3);
    expect(thread.map((t) => t.subject)).toEqual(['call 2', 'call 3', 'call 4']);
    expect(thread[0]).toMatchObject({ kind: 'CALL', body: 'notes 2', direction: 'OUT' });
    expect(
      await activitiesPort.threadFor(me.caller, { type: 'CAMPAIGN', id: String(contactId) }, 3),
    ).toEqual([]);
    expect(await activitiesPort.threadFor(me.caller, { type: 'CONTACT', id: 'bad' }, 3)).toEqual(
      [],
    );
    expect(await activitiesPort.threadFor(me.caller, ref, 500)).toHaveLength(4);
  });

  it('stats: touches by occurredAt plus tasks done, inside Manila day boundaries', async () => {
    const range = { start: '2026-11-02', end: '2026-11-03' };
    // 2026-11-01 23:59 Manila = 15:59Z on 1 Nov (outside); 2026-11-03 23:59 Manila (inside).
    await makeActivity({ occurredAt: new Date('2026-11-01T15:59:00Z') });
    await makeActivity({ occurredAt: new Date('2026-11-01T16:00:00Z') });
    await makeActivity({ occurredAt: new Date('2026-11-03T15:59:00Z') });
    await makeActivity({ occurredAt: new Date('2026-11-03T16:00:00Z') });
    await makeTask({ occurredAt: new Date('2026-11-02T02:00:00Z') });
    await makeTask({ doneAt: new Date('2026-11-02T08:00:00Z') });
    expect(await activitiesPort.stats(range)).toEqual({ logged: 3 });
  });
});
