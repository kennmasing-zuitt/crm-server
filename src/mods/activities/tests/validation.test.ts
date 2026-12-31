import mongoose, { Types } from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';

import type { RecordRef } from '../../../core/module.js';
import { addDays, manilaDate } from '../../../shared/time/manila.js';
import { fakeContext } from '../../../test/contexts.js';
import { useTestApp } from '../../../test/harness.js';
import { gqlAs, type SignedIn, signedInAs } from '../../../test/session.js';
import { ActivityModel } from '../db/activity.model.js';
import { logActivity } from '../service/log.js';
import { type ActivityOut, fakeRecords, LOG } from './fixtures.js';

const records = fakeRecords();
const { app } = useTestApp({ records: records.providers });

let rep: SignedIn;
let contact: RecordRef;

beforeAll(async () => {
  rep = await signedInAs(app(), 'SALES_REP', { fields: { team: 'NCR' } });
  contact = records.add('CONTACT', rep.user.id, 'Jose Reyes');
});

const log = (who: SignedIn, input: Record<string, unknown>) =>
  gqlAs<{ logActivity: ActivityOut }>(who, LOG, { input });
const fieldsOf = (res: { errors: { extensions: Record<string, unknown> }[] }) =>
  ((res.errors[0]?.extensions.fields ?? []) as { path: string; rule: string }[]).map(
    (f) => `${f.path}:${f.rule}`,
  );

describe('logActivity input rules', () => {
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
