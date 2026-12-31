import { Types } from 'mongoose';
import { beforeAll, describe, expect, it } from 'vitest';

import type { RecordRef } from '../../../core/module.js';
import type { Deal, Ticket } from '../../../generated/graphql.js';
import { addDays, manilaDate } from '../../../shared/time/manila.js';
import { makeCaller } from '../../../test/factories/callers.js';
import { makeActivity, makeTask } from '../../../test/factories/pipeline.js';
import { useTestApp } from '../../../test/harness.js';
import { gqlAs, type SignedIn, signedInAs } from '../../../test/session.js';
import { myDay } from '../service/myDay.js';
import { type ActivityOut, fakeRecords, LIST, MY_TASKS } from './fixtures.js';

const records = fakeRecords();
const { app } = useTestApp({ records: records.providers });
const oid = (id: string) => new Types.ObjectId(id);

let rep: SignedIn;
let rep2: SignedIn;
let rep3: SignedIn;
let manager: SignedIn;
let agent: SignedIn;
let contact: RecordRef;
let hidden: RecordRef;

type Page = { activities: { items: ActivityOut[]; nextCursor: string | null } };
const list = (who: SignedIn, vars: Record<string, unknown>) => gqlAs<Page>(who, LIST, vars);
const ref = (r: RecordRef) => ({ type: r.type, id: r.id });

beforeAll(async () => {
  rep = await signedInAs(app(), 'SALES_REP', { fields: { team: 'NCR' } });
  rep2 = await signedInAs(app(), 'SALES_REP', { fields: { team: 'NCR' } });
  rep3 = await signedInAs(app(), 'SALES_REP', { fields: { team: 'Cebu' } });
  manager = await signedInAs(app(), 'SALES_MANAGER', { fields: { team: 'NCR' } });
  agent = await signedInAs(app(), 'SUPPORT_AGENT');
  // `contact` is rep's (NCR team; agents read every contact); `hidden` is a deal only rep3 reads.
  contact = records.add('CONTACT', rep.user.id, 'Jose Reyes');
  hidden = records.add('DEAL', rep3.user.id, 'Cebu deal');
  const at = (h: number) => new Date(Date.UTC(2026, 11, 28, h));
  const links = { contactIds: [oid(contact.id)] };
  await makeActivity({
    subject: 'rep call 1',
    ownerId: oid(rep.user.id),
    occurredAt: at(1),
    links,
  });
  await makeActivity({
    subject: 'rep call 2',
    ownerId: oid(rep.user.id),
    occurredAt: at(2),
    links,
  });
  await makeActivity({
    kind: 'NOTE',
    direction: undefined,
    callOutcome: undefined,
    subject: 'rep note',
    ownerId: oid(rep.user.id),
    occurredAt: at(3),
    links: { contactIds: [oid(contact.id)], dealId: oid(hidden.id) },
  });
  await makeActivity({
    subject: 'rep2 call',
    ownerId: oid(rep2.user.id),
    occurredAt: at(4),
    links,
  });
  await makeActivity({
    subject: 'rep3 call',
    ownerId: oid(rep3.user.id),
    occurredAt: at(5),
    links,
  });
  await makeTask({
    subject: 'task for rep from rep3',
    ownerId: oid(rep3.user.id),
    assigneeId: oid(rep.user.id),
    occurredAt: at(6),
    links,
  });
});

const subjects = (res: { data: Page | null }) => res.data?.activities.items.map((a) => a.subject);

describe('activities(ref)', () => {
  it('lists the linked activities inside my scope, newest first (owner, or assignee of a task)', async () => {
    expect(subjects(await list(rep, { ref: ref(contact) }))).toEqual([
      'task for rep from rep3',
      'rep note',
      'rep call 2',
      'rep call 1',
    ]);
    expect(subjects(await list(manager, { ref: ref(contact) }))).toEqual([
      'task for rep from rep3',
      'rep2 call',
      'rep note',
      'rep call 2',
      'rep call 1',
    ]);
    expect(subjects(await list(agent, { ref: ref(contact) }))).toHaveLength(6);
  });

  it('a record I may not read is NOT_FOUND; a non-linkable type is a validation error', async () => {
    expect((await list(rep, { ref: ref(hidden) })).code).toBe('NOT_FOUND');
    expect((await list(rep, { ref: { type: 'DEAL', id: '64d0000000000000000000aa' } })).code).toBe(
      'NOT_FOUND',
    );
    const bad = await list(rep, { ref: { type: 'CAMPAIGN', id: contact.id } });
    expect(bad.errors[0]?.extensions.fields).toEqual([
      {
        path: 'ref.type',
        rule: 'invalid',
        message: 'Only contacts, companies, deals and tickets.',
      },
    ]);
  });

  it('links I may not read are left out of the DTO', async () => {
    const note = (await list(rep, { ref: ref(contact), kinds: ['NOTE'] })).data?.activities.items;
    expect(note).toHaveLength(1);
    expect(note?.[0]?.links).toEqual({
      contacts: [{ id: contact.id, title: 'Jose Reyes' }],
      company: null,
      deal: null,
      ticket: null,
    });
    const asAgent = await list(agent, { ref: ref(contact), kinds: ['NOTE'] });
    expect(asAgent.data?.activities.items[0]?.links.deal).toBeNull();
  });

  it('pages by cursor without gaps or repeats; a broken cursor names the field', async () => {
    const first = await list(agent, { ref: ref(contact), first: 4 });
    expect(first.data?.activities.items).toHaveLength(4);
    const cursor = first.data?.activities.nextCursor;
    expect(cursor).toBeTruthy();
    const second = await list(agent, { ref: ref(contact), first: 4, cursor });
    expect(subjects(second)).toEqual(['rep call 2', 'rep call 1']);
    expect(second.data?.activities.nextCursor).toBeNull();
    const broken = await list(agent, { ref: ref(contact), cursor: 'bm9wZQ' });
    expect(broken.errors[0]?.extensions.fields).toEqual([
      { path: 'cursor', rule: 'invalid', message: 'Not a valid value.' },
    ]);
    expect((await list(agent, { ref: ref(contact), first: 51 })).code).toBe('VALIDATION_ERROR');
  });

  it('roles without activities:read are refused at the gate', async () => {
    const marketing = await signedInAs(app(), 'MARKETING');
    expect((await list(marketing, { ref: ref(contact) })).code).toBe('FORBIDDEN');
  });
});

type Tasks = {
  myTasks: { items: { subject: string; dueOn: string }[]; nextCursor: string | null };
};

describe('myTasks', () => {
  it('my open tasks soonest first, done tasks latest first, paged', async () => {
    const me = await signedInAs(app(), 'SALES_REP', { fields: { team: 'NCR' } });
    const today = manilaDate();
    const mine = { assigneeId: oid(me.user.id), ownerId: oid(me.user.id) };
    await makeTask({ ...mine, subject: 'later', dueOn: addDays(today, 3) });
    await makeTask({ ...mine, subject: 'overdue', dueOn: addDays(today, -2) });
    await makeTask({ ...mine, subject: 'today', dueOn: today });
    await makeTask({ ...mine, subject: 'done old', dueOn: addDays(today, -9), doneAt: new Date() });
    await makeTask({ ...mine, subject: 'done new', dueOn: addDays(today, -1), doneAt: new Date() });
    await makeTask({ subject: 'not mine', dueOn: today });
    const open = await gqlAs<Tasks>(me, MY_TASKS, { first: 2 });
    expect(open.data?.myTasks.items.map((t) => t.subject)).toEqual(['overdue', 'today']);
    const rest = await gqlAs<Tasks>(me, MY_TASKS, {
      first: 2,
      cursor: open.data?.myTasks.nextCursor,
    });
    expect(rest.data?.myTasks).toMatchObject({
      items: [{ subject: 'later', dueOn: addDays(today, 3), doneAt: null }],
      nextCursor: null,
    });
    const done = await gqlAs<Tasks>(me, MY_TASKS, { open: false });
    expect(done.data?.myTasks.items.map((t) => t.subject)).toEqual(['done new', 'done old']);
  });

  it('an empty page without activities:read', async () => {
    const marketing = await signedInAs(app(), 'MARKETING');
    const res = await gqlAs<Tasks>(marketing, MY_TASKS, {});
    expect(res.errors).toEqual([]);
    expect(res.data?.myTasks).toEqual({ items: [], nextCursor: null });
  });
});

describe('myDay', () => {
  const MY_DAY = `{ myDay { tasksDue { subject } overdue { subject } staleDeals { id }
    followUps { id } breachingTickets { id } } }`;

  it("Manila today's and overdue open tasks assigned to me; deal and ticket parts via ports", async () => {
    const me = await signedInAs(app(), 'SALES_REP', { fields: { team: 'NCR' } });
    const today = manilaDate();
    const mine = { assigneeId: oid(me.user.id), ownerId: oid(me.user.id) };
    await makeTask({ ...mine, subject: 'call back Liza', dueOn: today });
    await makeTask({ ...mine, subject: 'send SOA', dueOn: addDays(today, -3) });
    await makeTask({ ...mine, subject: 'tomorrow', dueOn: addDays(today, 1) });
    await makeTask({ ...mine, subject: 'done today', dueOn: today, doneAt: new Date() });
    const res = await gqlAs<{ myDay: Record<string, { subject?: string }[]> }>(me, MY_DAY);
    expect(res.errors).toEqual([]);
    expect(res.data?.myDay.tasksDue?.map((t) => t.subject)).toEqual(['call back Liza']);
    expect(res.data?.myDay.overdue?.map((t) => t.subject)).toEqual(['send SOA']);
  });

  it('each part degrades on its own: no activities:read -> no tasks, ports still asked', async () => {
    const asked: string[] = [];
    const deal = { id: 'd1' } as Deal;
    const ticket = { id: 't1' } as Ticket;
    const deps = {
      deals: {
        staleFor: async (_c: unknown, limit?: number) => (asked.push(`stale:${limit}`), [deal]),
        followUpsDue: async (_c: unknown, limit?: number) => (
          asked.push(`follow:${limit}`),
          [deal]
        ),
      },
      tickets: {
        breachingFor: async (_c: unknown, limit?: number) => (asked.push(`sla:${limit}`), [ticket]),
      },
    };
    const { caller } = makeCaller(['tickets:read']);
    const day = await myDay(caller, deps, new Date(Date.UTC(2026, 11, 30, 17, 30)));
    expect(day).toEqual({
      tasksDue: [],
      overdue: [],
      staleDeals: [deal],
      followUps: [deal],
      breachingTickets: [ticket],
    });
    expect(asked.sort()).toEqual(['follow:50', 'sla:50', 'stale:50']);
  });

  it('uses the Manila calendar: 17:30 UTC is already tomorrow in Manila', async () => {
    const { caller, principal } = makeCaller(['activities:read'], 'OWN');
    const mine = { assigneeId: oid(principal.id), ownerId: oid(principal.id) };
    await makeTask({ ...mine, subject: 'due 31 Dec', dueOn: '2026-12-31' });
    const none = {
      deals: { staleFor: async () => [], followUpsDue: async () => [] },
      tickets: { breachingFor: async () => [] },
    };
    const day = await myDay(caller, none, new Date(Date.UTC(2026, 11, 30, 17, 30)));
    expect(day.tasksDue.map((t) => t.subject)).toEqual(['due 31 Dec']);
    const before = await myDay(caller, none, new Date(Date.UTC(2026, 11, 30, 15, 59)));
    expect(before.tasksDue).toEqual([]);
  });
});
