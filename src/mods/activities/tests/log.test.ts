import mongoose, { Types } from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';

import type { RecordRef } from '../../../core/module.js';
import { fakeContext } from '../../../test/contexts.js';
import { useTestApp } from '../../../test/harness.js';
import { gqlAs, type SignedIn, signedInAs } from '../../../test/session.js';
import { manilaDate, addDays } from '../../../shared/time/manila.js';
import { ActivityModel } from '../db/activity.model.js';
import { logActivity } from '../service/log.js';
import {
  type ActivityOut,
  entriesOf,
  fakeRecords,
  LOG,
  recordingHook,
  TIMELINE,
} from './fixtures.js';

const records = fakeRecords();
const hooks = recordingHook();
const { app } = useTestApp({ records: records.providers, timelineHooks: [hooks.hook] });

let rep: SignedIn;
let rep2: SignedIn;
let manager: SignedIn;
let agent: SignedIn;
let contact: RecordRef;
let company: RecordRef;
let deal: RecordRef;
let cebuContact: RecordRef;

beforeAll(async () => {
  rep = await signedInAs(app(), 'SALES_REP', { fields: { team: 'NCR' } });
  rep2 = await signedInAs(app(), 'SALES_REP', { fields: { team: 'NCR' } });
  manager = await signedInAs(app(), 'SALES_MANAGER', { fields: { team: 'NCR' } });
  agent = await signedInAs(app(), 'SUPPORT_AGENT');
  const rep3 = await signedInAs(app(), 'SALES_REP', { fields: { team: 'Cebu' } });
  contact = records.add('CONTACT', rep.user.id, 'Jose Reyes');
  company = records.add('COMPANY', rep.user.id, 'Reyes Hardware');
  deal = records.add('DEAL', rep.user.id, 'Reyes Hardware – 50 POS units');
  cebuContact = records.add('CONTACT', rep3.user.id, 'Ana Lim');
});

type Log = { logActivity: ActivityOut };
const log = (who: SignedIn, input: Record<string, unknown>) => gqlAs<Log>(who, LOG, { input });
const fieldsOf = (res: { errors: { extensions: Record<string, unknown> }[] }) =>
  ((res.errors[0]?.extensions.fields ?? []) as { path: string; rule: string }[]).map(
    (f) => `${f.path}:${f.rule}`,
  );

describe('logActivity', () => {
  it('a call on my contact, company and deal: one activity, one entry on every linked record', async () => {
    const occurredAt = new Date(Date.now() - 2 * 3600_000);
    const res = await log(rep, {
      kind: 'CALL',
      subject: 'Discovery call',
      body: 'Customer asked for 50 units by March.',
      occurredAt: occurredAt.toISOString(),
      durationMin: 12,
      callOutcome: 'CONNECTED',
      links: { contactIds: [contact.id], companyId: company.id, dealId: deal.id },
    });
    expect(res.errors).toEqual([]);
    const a = res.data!.logActivity;
    expect(a).toMatchObject({
      kind: 'CALL',
      direction: 'OUT',
      callOutcome: 'CONNECTED',
      durationMin: 12,
      version: 1,
      dueOn: null,
      assignee: null,
      owner: { id: rep.user.id, name: 'Carmela Villanueva' },
    });
    expect(a.occurredAt).toBe(occurredAt.toISOString());
    expect(a.links.contacts).toEqual([{ id: contact.id, title: 'Jose Reyes' }]);
    expect(a.links.company?.title).toBe('Reyes Hardware');
    expect(a.links.deal?.title).toBe('Reyes Hardware – 50 POS units');

    const entries = await entriesOf(a.id);
    expect(entries).toHaveLength(1);
    const entry = entries[0]!;
    expect(entry.kind).toBe('CALL_LOGGED');
    expect(entry.at.toISOString()).toBe(occurredAt.toISOString());
    expect(entry.summary).toBe('Outbound call, connected, 12 min');
    expect(entry.meta).toEqual({ direction: 'OUT', callOutcome: 'CONNECTED' });
    expect(entry.refs.map((r: { type: string }) => r.type)).toEqual([
      'ACTIVITY',
      'CONTACT',
      'COMPANY',
      'DEAL',
    ]);
    expect(hooks.seen.map((e) => e.id)).toContain(String(entry._id));

    for (const ref of [contact, company, deal]) {
      const tl = await gqlAs<{ timeline: { items: { kind: string; subject: { id: string } }[] } }>(
        rep,
        TIMELINE,
        { ref: { type: ref.type, id: ref.id } },
      );
      expect(tl.data?.timeline.items[0], ref.type).toMatchObject({
        kind: 'CALL_LOGGED',
        subject: { id: a.id },
      });
    }
  });

  it('defaults: email direction OUT, occurredAt now; a note keeps no direction', async () => {
    const before = Date.now();
    const email = await log(rep, {
      kind: 'EMAIL',
      subject: 'Quote sent',
      links: { dealId: deal.id },
    });
    expect(email.data?.logActivity.direction).toBe('OUT');
    expect(Date.parse(email.data!.logActivity.occurredAt)).toBeGreaterThanOrEqual(before - 1000);
    expect((await entriesOf(email.data!.logActivity.id))[0]?.summary).toBe('Email sent');
    const note = await log(rep, {
      kind: 'NOTE',
      subject: 'Prefers Viber',
      links: { companyId: company.id },
    });
    expect(note.data?.logActivity).toMatchObject({ direction: null, callOutcome: null, body: '' });
  });

  it('a meeting with followUpOn also creates my open follow-up task with the same links', async () => {
    const due = addDays(manilaDate(), 3);
    const res = await log(rep, {
      kind: 'MEETING',
      subject: 'Site visit in Pasig',
      durationMin: 60,
      followUpOn: due,
      links: { contactIds: [contact.id], dealId: deal.id },
    });
    expect(res.errors).toEqual([]);
    const task = await ActivityModel.findOne({
      kind: 'TASK',
      subject: 'Follow up: Site visit in Pasig',
    }).lean();
    expect(task?.dueOn).toBe(due);
    expect(task?.doneAt).toBeUndefined();
    expect(String(task?.assigneeId)).toBe(rep.user.id);
    expect(String(task?.links.dealId)).toBe(deal.id);
    expect(task?.links.contactIds.map(String)).toEqual([contact.id]);
    const [created] = await entriesOf(String(task!._id));
    expect(created).toMatchObject({
      kind: 'TASK_CREATED',
      meta: { dueOn: due, assigneeId: rep.user.id },
    });
  });

  it('a task is assigned to me unless I name an active person who can work on activities', async () => {
    const due = manilaDate();
    const mine = await log(rep, {
      kind: 'TASK',
      subject: 'Send proposal',
      dueOn: due,
      links: { dealId: deal.id },
    });
    expect(mine.data?.logActivity.assignee?.id).toBe(rep.user.id);
    const theirs = await log(rep, {
      kind: 'TASK',
      subject: 'Check stock',
      dueOn: due,
      assigneeId: rep2.user.id,
      links: { dealId: deal.id },
    });
    expect(theirs.data?.logActivity.assignee?.id).toBe(rep2.user.id);
    const viewer = await signedInAs(app(), 'VIEWER');
    const disabled = await signedInAs(app(), 'SALES_REP', { fields: { status: 'DISABLED' } });
    for (const assigneeId of [
      viewer.user.id,
      disabled.user.id,
      new Types.ObjectId().toHexString(),
    ]) {
      const res = await log(rep, {
        kind: 'TASK',
        subject: 'x',
        dueOn: due,
        assigneeId,
        links: { dealId: deal.id },
      });
      expect(fieldsOf(res), assigneeId).toEqual(['input.assigneeId:not_eligible']);
    }
  });

  it('refuses broken input field by field and stores nothing', async () => {
    const count = await ActivityModel.countDocuments();
    const links = { contactIds: [contact.id] };
    const cases: [Record<string, unknown>, string][] = [
      [{ kind: 'NOTE', subject: 'x'.repeat(161), links }, 'input.subject:too_long'],
      [{ kind: 'NOTE', subject: '   ', links }, 'input.subject:required'],
      [{ kind: 'NOTE', subject: 'x', body: 'y'.repeat(5001), links }, 'input.body:too_long'],
      [{ kind: 'CALL', subject: 'x', links }, 'input.callOutcome:required'],
      [{ kind: 'NOTE', subject: 'x', direction: 'IN', links }, 'input.direction:kind'],
      [
        { kind: 'CALL', subject: 'x', callOutcome: 'BUSY', dueOn: '2027-01-04', links },
        'input.dueOn:kind',
      ],
      [
        { kind: 'NOTE', subject: 'x', followUpOn: addDays(manilaDate(), 1), links },
        'input.followUpOn:kind',
      ],
      [
        { kind: 'MEETING', subject: 'x', followUpOn: addDays(manilaDate(), -1), links },
        'input.followUpOn:past',
      ],
      [{ kind: 'TASK', subject: 'x', links }, 'input.dueOn:required'],
      [
        {
          kind: 'TASK',
          subject: 'x',
          dueOn: manilaDate(),
          occurredAt: new Date().toISOString(),
          links,
        },
        'input.occurredAt:kind',
      ],
      [
        {
          kind: 'NOTE',
          subject: 'x',
          occurredAt: new Date(Date.now() + 3600_000).toISOString(),
          links,
        },
        'input.occurredAt:future',
      ],
      [{ kind: 'MEETING', subject: 'x', durationMin: 1441, links }, 'input.durationMin:too_big'],
      [
        { kind: 'NOTE', subject: 'x', links: { contactIds: ['nope'] } },
        'input.links.contactIds.0:invalid',
      ],
    ];
    for (const [input, field] of cases) {
      const res = await log(rep, input);
      expect(res.code, field).toBe('VALIDATION_ERROR');
      expect(fieldsOf(res), field).toContain(field);
    }
    const eleven = Array.from({ length: 11 }, () => records.add('CONTACT', rep.user.id).id);
    const tooMany = await log(rep, { kind: 'NOTE', subject: 'x', links: { contactIds: eleven } });
    expect(fieldsOf(tooMany)).toEqual(['input.links.contactIds:too_big']);
    const none = await log(rep, { kind: 'NOTE', subject: 'x', links: { contactIds: [] } });
    expect(none.code).toBe('LINK_REQUIRED');
    expect(await ActivityModel.countDocuments()).toBe(count);
  });

  it('every link must be readable under my own scope: out of scope is NOT_FOUND', async () => {
    const count = await ActivityModel.countDocuments();
    const outside = await log(rep, {
      kind: 'NOTE',
      subject: 'x',
      links: { contactIds: [contact.id, cebuContact.id] },
    });
    expect(outside.code).toBe('NOT_FOUND');
    expect(outside.errors[0]?.message).toBe('Contact not found.');
    const unknown = await log(rep, {
      kind: 'NOTE',
      subject: 'x',
      links: { dealId: new Types.ObjectId().toHexString() },
    });
    expect(unknown.code).toBe('NOT_FOUND');
    expect(
      (await log(manager, { kind: 'NOTE', subject: 'x', links: { contactIds: [cebuContact.id] } }))
        .code,
    ).toBe('NOT_FOUND');
    expect(await ActivityModel.countDocuments()).toBe(count);
    const team = await log(manager, {
      kind: 'NOTE',
      subject: 'Team note',
      links: { contactIds: [contact.id] },
    });
    expect(team.errors).toEqual([]);
    const anyone = await log(agent, {
      kind: 'NOTE',
      subject: 'Agent note',
      links: { contactIds: [cebuContact.id] },
    });
    expect(anyone.errors).toEqual([]);
  });

  it('roles without activities:write are refused at the gate', async () => {
    for (const role of ['VIEWER', 'MARKETING', 'SUPPORT_ADMIN'] as const) {
      const who = await signedInAs(app(), role);
      const res = await log(who, {
        kind: 'NOTE',
        subject: 'x',
        links: { contactIds: [contact.id] },
      });
      expect(res.code, role).toBe('FORBIDDEN');
    }
  });
});

describe('logActivity is one transaction', () => {
  it('a failing timeline write leaves no activity behind', async () => {
    const before = await ActivityModel.countDocuments();
    const principalId = new Types.ObjectId().toHexString();
    const linked = {
      type: 'CONTACT' as const,
      id: new Types.ObjectId().toHexString(),
      title: 'Ana Cruz',
    };
    const { ctx } = fakeContext({
      principal: {
        id: principalId,
        email: 'a@crm.local',
        roleKey: 'SALES_REP',
        name: { given: 'A', family: 'B' },
        team: null,
        lastSignInAt: null,
      },
      permissions: new Set(['activities:write']),
      scopes: new Map([['activities:write', 'OWN']]),
      records: { canRead: async () => true, describe: async () => [linked] },
      timeline: {
        add: async () => {
          throw new Error('timeline down');
        },
        addMany: async () => 0,
      },
    });
    const input = {
      kind: 'NOTE' as const,
      subject: 'x',
      body: '',
      links: { contactIds: [linked.id] },
    };
    await expect(logActivity(ctx, input)).rejects.toThrow('timeline down');
    expect(await ActivityModel.countDocuments()).toBe(before);
    expect(mongoose.connection.readyState).toBe(1);
  });
});
