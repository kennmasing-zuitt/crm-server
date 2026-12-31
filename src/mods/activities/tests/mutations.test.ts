import { beforeAll, describe, expect, it } from 'vitest';

import type { RecordRef } from '../../../core/module.js';
import { addDays, manilaDate } from '../../../shared/time/manila.js';
import { useTestApp } from '../../../test/harness.js';
import { gqlAs, type SignedIn, signedInAs } from '../../../test/session.js';
import { ActivityModel } from '../db/activity.model.js';
import {
  type ActivityOut,
  COMPLETE,
  entriesOf,
  fakeRecords,
  LOG,
  recordingHook,
  UPDATE,
} from './fixtures.js';

const records = fakeRecords();
const hooks = recordingHook();
const { app } = useTestApp({ records: records.providers, timelineHooks: [hooks.hook] });

let rep: SignedIn;
let rep2: SignedIn;
let rep3: SignedIn;
let manager: SignedIn;
let deal: RecordRef;
let contact: RecordRef;

beforeAll(async () => {
  rep = await signedInAs(app(), 'SALES_REP', { fields: { team: 'NCR' } });
  rep2 = await signedInAs(app(), 'SALES_REP', { fields: { team: 'NCR' } });
  rep3 = await signedInAs(app(), 'SALES_REP', { fields: { team: 'Cebu' } });
  manager = await signedInAs(app(), 'SALES_MANAGER', { fields: { team: 'NCR' } });
  deal = records.add('DEAL', rep.user.id, 'Masagana Foods – cold chain');
  contact = records.add('CONTACT', rep.user.id, 'Liza Santos');
});

const log = async (who: SignedIn, input: Record<string, unknown>) => {
  const res = await gqlAs<{ logActivity: ActivityOut }>(who, LOG, { input });
  expect(res.errors).toEqual([]);
  return res.data!.logActivity;
};
const update = (who: SignedIn, id: string, v: number, input: Record<string, unknown>) =>
  gqlAs<{ updateActivity: ActivityOut }>(who, UPDATE, { id, v, input });
const complete = (who: SignedIn, id: string, v: number, f?: string) =>
  gqlAs<{ completeTask: ActivityOut }>(who, COMPLETE, { id, v, f });
const task = (who: SignedIn, extra: Record<string, unknown> = {}) =>
  log(who, {
    kind: 'TASK',
    subject: 'Send revised quotation',
    dueOn: addDays(manilaDate(), 2),
    links: { dealId: deal.id, contactIds: [contact.id] },
    ...extra,
  });

describe('updateActivity', () => {
  it('replaces the editable fields, bumps the version and writes ACTIVITY_UPDATED with the field names', async () => {
    const call = await log(rep, {
      kind: 'CALL',
      subject: 'Intro call',
      callOutcome: 'NO_ANSWER',
      durationMin: 2,
      links: { contactIds: [contact.id] },
    });
    const res = await update(rep, call.id, 1, {
      subject: 'Intro call',
      body: 'Called back, will email specs.',
      callOutcome: 'CONNECTED',
      occurredAt: null,
    });
    expect(res.errors).toEqual([]);
    expect(res.data?.updateActivity).toMatchObject({
      version: 2,
      callOutcome: 'CONNECTED',
      durationMin: null,
      body: 'Called back, will email specs.',
      occurredAt: call.occurredAt,
    });
    const entries = await entriesOf(call.id);
    expect(entries.map((e) => e.kind)).toEqual(['CALL_LOGGED', 'ACTIVITY_UPDATED']);
    expect(entries[1]?.meta).toEqual({ fields: ['body', 'durationMin', 'callOutcome'] });
    expect(entries[1]?.summary).toBe('Call updated: notes, duration, outcome');
  });

  it('unchanged input writes nothing; a stale version is VERSION_CONFLICT with the current one', async () => {
    const note = await log(rep, { kind: 'NOTE', subject: 'Budget', links: { dealId: deal.id } });
    const same = await update(rep, note.id, 1, { subject: 'Budget' });
    expect(same.data?.updateActivity.version).toBe(1);
    expect(await entriesOf(note.id)).toHaveLength(1);
    await update(rep, note.id, 1, { subject: 'Budget approved' });
    const stale = await update(rep, note.id, 1, { subject: 'Budget on hold' });
    expect(stale.code).toBe('VERSION_CONFLICT');
    expect(stale.errors[0]?.extensions.currentVersion).toBe(2);
    expect((await ActivityModel.findById(note.id).lean())?.subject).toBe('Budget approved');
  });

  it('kind rules apply to updates too, and kind and links stay fixed', async () => {
    const note = await log(rep, {
      kind: 'NOTE',
      subject: 'Prefers calls',
      links: { dealId: deal.id },
    });
    const res = await update(rep, note.id, 1, { subject: 'x', callOutcome: 'BUSY' });
    expect(res.code).toBe('VALIDATION_ERROR');
    expect(res.errors[0]?.extensions.fields).toEqual([
      { path: 'input.callOutcome', rule: 'kind', message: 'Only for CALL.' },
    ]);
  });

  it("an open task's new due date reaches the timeline meta (the deals hook moves next activity)", async () => {
    const t = await task(rep);
    const due = addDays(manilaDate(), 5);
    const res = await update(rep, t.id, 1, { subject: t.subject, dueOn: due });
    expect(res.data?.updateActivity.dueOn).toBe(due);
    const [, updated] = await entriesOf(t.id);
    expect(updated?.meta).toEqual({ fields: ['dueOn'], dueOn: due });
    expect(hooks.seen.at(-1)?.meta).toEqual({ fields: ['dueOn'], dueOn: due });
  });

  it('outside my scope is NOT_FOUND; my team manager may edit; the assignee may edit', async () => {
    const mine = await log(rep, {
      kind: 'NOTE',
      subject: 'Scope check',
      links: { dealId: deal.id },
    });
    expect((await update(rep3, mine.id, 1, { subject: 'x' })).code).toBe('NOT_FOUND');
    expect((await update(rep2, mine.id, 1, { subject: 'x' })).code).toBe('NOT_FOUND');
    const byManager = await update(manager, mine.id, 1, { subject: 'Scope check (mgr)' });
    expect(byManager.errors).toEqual([]);
    const assigned = await task(rep, { assigneeId: rep3.user.id });
    const byAssignee = await update(rep3, assigned.id, 1, {
      subject: 'Quotation v2',
      dueOn: assigned.dueOn,
    });
    expect(byAssignee.errors).toEqual([]);
    expect((await update(rep, '64d0000000000000000000aa', 1, { subject: 'x' })).code).toBe(
      'NOT_FOUND',
    );
  });
});

describe('completeTask', () => {
  it('marks an open task done with TASK_COMPLETED on every linked record', async () => {
    const t = await task(rep);
    const res = await complete(rep, t.id, 1);
    expect(res.errors).toEqual([]);
    expect(res.data?.completeTask.version).toBe(2);
    expect(Date.parse(res.data!.completeTask.doneAt!)).toBeGreaterThan(Date.now() - 60_000);
    const entries = await entriesOf(t.id);
    expect(entries.map((e) => e.kind)).toEqual(['TASK_CREATED', 'TASK_COMPLETED']);
    expect(entries[1]?.refs.map((r: { type: string }) => r.type)).toEqual([
      'ACTIVITY',
      'CONTACT',
      'DEAL',
    ]);
  });

  it('followUpOn creates the next open task: same subject, links and assignee', async () => {
    const t = await task(rep, { assigneeId: rep2.user.id });
    const due = addDays(manilaDate(), 7);
    expect((await complete(rep2, t.id, 1, due)).errors).toEqual([]);
    const next = await ActivityModel.findOne({
      kind: 'TASK',
      dueOn: due,
      _id: { $ne: t.id },
    }).lean();
    expect(next?.subject).toBe(t.subject);
    expect(String(next?.assigneeId)).toBe(rep2.user.id);
    expect(String(next?.links.dealId)).toBe(deal.id);
    expect(next?.doneAt).toBeUndefined();
    expect((await entriesOf(String(next!._id)))[0]?.kind).toBe('TASK_CREATED');
  });

  it('TASK_STATE for a done task or a non-task; past followUpOn and stale versions are refused', async () => {
    const t = await task(rep);
    const past = await complete(rep, t.id, 1, addDays(manilaDate(), -1));
    expect(past.errors[0]?.extensions.fields).toEqual([
      { path: 'followUpOn', rule: 'past', message: 'Must be today or later.' },
    ]);
    expect((await complete(rep, t.id, 9)).code).toBe('VERSION_CONFLICT');
    expect((await complete(rep, t.id, 1)).errors).toEqual([]);
    expect((await complete(rep, t.id, 2)).code).toBe('TASK_STATE');
    const note = await log(rep, {
      kind: 'NOTE',
      subject: 'Not a task',
      links: { dealId: deal.id },
    });
    expect((await complete(rep, note.id, 1)).code).toBe('TASK_STATE');
    const done = await update(rep, t.id, 2, {
      subject: t.subject,
      dueOn: addDays(manilaDate(), 9),
    });
    expect(done.code).toBe('TASK_STATE');
  });

  it('outside my scope is NOT_FOUND; viewers are refused at the gate', async () => {
    const t = await task(rep);
    expect((await complete(rep3, t.id, 1)).code).toBe('NOT_FOUND');
    const viewer = await signedInAs(app(), 'VIEWER');
    expect((await complete(viewer, t.id, 1)).code).toBe('FORBIDDEN');
    expect((await ActivityModel.findById(t.id).lean())?.doneAt).toBeUndefined();
  });
});
