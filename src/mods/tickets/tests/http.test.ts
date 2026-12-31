import { describe, expect, it } from 'vitest';

import { makeUser } from '../../../test/factories/users.js';
import { makeTicket } from '../../../test/factories/service.js';
import { useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs } from '../../../test/session.js';
import { addBusinessMinutes } from '../../../shared/time/business.js';
import { ticketsPort } from '../index.js';
import { fakeRecords } from './helpers.js';

// End to end over HTTP: guard, real transactions, the real timeline writer and hooks. Contacts
// and companies come from a fake record provider (their module is another writer's).
const people = fakeRecords();
const { app } = useTestApp({
  records: { CONTACT: people.provider, COMPANY: people.provider, TICKET: ticketsPort },
});

const TICKET = `id ref status priority slaState version firstResponseDueAt firstRespondedAt createdAt
  contact { type id title } company { title } assignee { id name }`;
const OPEN = `mutation ($input: OpenTicketInput!) { openTicket(input: $input) { ${TICKET} } }`;
const LIST = `query ($filter: TicketFilter, $cursor: String, $first: Int) {
  tickets(filter: $filter, cursor: $cursor, first: $first) { total nextCursor items { id ref slaState } } }`;
const POOL = `mutation ($ids: [ID!]!) { setRoutingPool(agentIds: $ids) { agents { id name } } }`;

type Opened = {
  openTicket: {
    id: string;
    ref: string;
    version: number;
    createdAt: string;
    firstResponseDueAt: string;
    assignee: { id: string } | null;
    contact: { title: string };
  };
};

describe('tickets over GraphQL', () => {
  it('an agent opens a ticket: round robin, SLA, and the timeline shows it with the contact', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    const agentA = await makeUser({ roleKey: 'SUPPORT_AGENT' });
    const agentB = await makeUser({ roleKey: 'SUPPORT_AGENT' });
    const pool = await gqlAs(admin, POOL, { ids: [agentA.id, agentB.id] });
    expect(pool.errors).toEqual([]);
    const agent = await signedInAs(app(), 'SUPPORT_AGENT');
    const contactId = people.add('Rosario Dizon');
    const companyId = people.add('Dizon Bakery');
    const res = await gqlAs<Opened>(agent, OPEN, {
      input: {
        subject: 'Order not delivered',
        description: 'Order 1182 missing.',
        contactId,
        companyId,
      },
    });
    expect(res.errors).toEqual([]);
    const t = res.data!.openTicket;
    expect(t.assignee?.id).toBe(agentA.id);
    expect(t.contact.title).toBe('Rosario Dizon');
    expect(new Date(t.firstResponseDueAt)).toEqual(addBusinessMinutes(new Date(t.createdAt), 240));
    const timeline = await gqlAs<{ timeline: { items: Array<{ kind: string }> } }>(
      agent,
      'query ($ref: RecordRefInput!) { timeline(ref: $ref) { items { kind } } }',
      { ref: { type: 'TICKET', id: t.id } },
    );
    expect(timeline.data?.timeline.items.map((i) => i.kind).sort()).toEqual([
      'TICKET_ASSIGNED',
      'TICKET_OPENED',
    ]);
    const second = await gqlAs<Opened>(agent, OPEN, {
      input: { subject: 'Second', description: 'x', contactId },
    });
    expect(second.data?.openTicket.assignee?.id).toBe(agentB.id);
  });

  it('a public reply over HTTP answers the SLA and moves lastActivityAt through the hook', async () => {
    const agent = await signedInAs(app(), 'SUPPORT_AGENT');
    const contactId = people.add('Nestor Uy');
    const opened = await gqlAs<Opened>(agent, OPEN, {
      input: { subject: 'Invoice copy', description: 'Need a copy.', contactId },
    });
    const id = opened.data!.openTicket.id;
    const reply = await gqlAs<{
      replyToTicket: {
        ticket: { status: string; slaState: string; lastActivityAt: string };
        messages: Array<{ author: { id: string } }>;
      };
    }>(
      agent,
      'mutation ($id: ID!) { replyToTicket(id: $id, body: "Sent today.", public: true) { ticket { status slaState lastActivityAt } messages { author { id } } } }',
      { id },
    );
    expect(reply.errors).toEqual([]);
    expect(reply.data?.replyToTicket.ticket.status).toBe('OPEN');
    expect(['MET', 'BREACHED']).toContain(reply.data?.replyToTicket.ticket.slaState);
    expect(reply.data?.replyToTicket.messages[0]?.author.id).toBe(agent.user.id);
    expect(reply.data?.replyToTicket.ticket.lastActivityAt).not.toBeNull();
  });

  it('lists most urgent first with keyset paging and filters', async () => {
    const viewer = await signedInAs(app(), 'VIEWER');
    const base = Date.UTC(2020, 0, 6, 1);
    for (let i = 0; i < 5; i += 1)
      await makeTicket({ firstResponseDueAt: new Date(base + i * 3_600_000), status: 'PENDING' });
    const first = await gqlAs<{
      tickets: {
        total: number;
        nextCursor: string;
        items: Array<{ id: string; slaState: string }>;
      };
    }>(viewer, LIST, { filter: { status: 'PENDING' }, first: 3 });
    expect(first.errors).toEqual([]);
    expect(first.data?.tickets.total).toBe(5);
    expect(first.data?.tickets.items.every((i) => i.slaState === 'BREACHED')).toBe(true);
    const rest = await gqlAs<{
      tickets: { nextCursor: string | null; items: Array<{ id: string }> };
    }>(viewer, LIST, {
      filter: { status: 'PENDING' },
      first: 3,
      cursor: first.data?.tickets.nextCursor,
    });
    expect(rest.data?.tickets.items).toHaveLength(2);
    expect(rest.data?.tickets.nextCursor).toBeNull();
    const ids = [...first.data!.tickets.items, ...rest.data!.tickets.items].map((i) => i.id);
    expect(new Set(ids).size).toBe(5);
    const bad = await gqlAs(viewer, LIST, { cursor: 'not-a-cursor' });
    expect(bad.errors[0]?.extensions.fields).toEqual([
      { path: 'cursor', rule: 'invalid', message: 'Not a valid cursor.' },
    ]);
  });

  it('read-only roles read but cannot write; an unknown id is NOT_FOUND', async () => {
    const t = await makeTicket();
    for (const role of ['VIEWER', 'SUPPORT_ADMIN'] as const) {
      const who = await signedInAs(app(), role);
      const read = await gqlAs<{ ticket: { ticket: { ref: string } } }>(
        who,
        'query ($id: ID!) { ticket(id: $id) { ticket { ref } messages { id } } }',
        { id: t.id },
      );
      expect(read.data?.ticket.ticket.ref).toBe(t.doc.ref);
      const write = await gqlAs(
        who,
        'mutation ($id: ID!) { closeTicket(id: $id, expectedVersion: 1) { id } }',
        { id: t.id },
      );
      expect(write.code).toBe('FORBIDDEN');
    }
    const agent = await signedInAs(app(), 'SUPPORT_AGENT');
    const missing = await gqlAs(
      agent,
      'query { ticket(id: "64d0000000000000000000ab") { ticket { id } } }',
    );
    expect(missing.code).toBe('NOT_FOUND');
    const assign = await gqlAs(
      agent,
      'mutation ($id: ID!, $a: ID!) { assignTicket(id: $id, assigneeId: $a) { id } }',
      { id: t.id, a: agent.user.id },
    );
    expect(assign.code).toBe('FORBIDDEN');
  });

  it('assignTicket refuses a non-agent; csat fields are public and refuse unknown tokens', async () => {
    const admin = await signedInAs(app(), 'SUPER_ADMIN');
    const t = await makeTicket();
    const rep = await makeUser({ roleKey: 'SALES_REP', fields: { team: 'NCR' } });
    const refused = await gqlAs(
      admin,
      'mutation ($id: ID!, $a: ID!) { assignTicket(id: $id, assigneeId: $a) { id } }',
      { id: t.id, a: rep.id },
    );
    expect(refused.code).toBe('AGENT_NOT_ELIGIBLE');
    const anonymous = (await signedInAs(app(), 'VIEWER')).client;
    anonymous.cookie = null;
    const asked = await anonymous.gql(
      `query { csatRequest(token: "${'C'.repeat(43)}") { ticketRef } }`,
    );
    expect(asked.code).toBe('CSAT_TOKEN_INVALID');
    const sent = await anonymous.gql(
      `mutation { submitCsat(token: "${'C'.repeat(43)}", score: 5) }`,
    );
    expect(sent.code).toBe('CSAT_TOKEN_INVALID');
  });
});
