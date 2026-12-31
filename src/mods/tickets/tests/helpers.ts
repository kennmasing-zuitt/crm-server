import { Types } from 'mongoose';

import type { RecordProvider } from '../../../core/module.js';
import type { RecordRef, TimelineEntryInput, TimelineWriter } from '../../../core/ports.js';
import type { OutboundMessage } from '../../mail/index.js';
import type { Scope } from '../../../core/module.js';
import { makeCaller } from '../../../test/factories/callers.js';
import type { TicketDeps } from '../service/deps.js';
import { openTicket, type WriteCaller } from '../service/open.js';
import { closeTicket } from '../service/status.js';

/** A fake contact/company directory: ids it knows are readable, titled by name. */
export function fakeRecords() {
  const titles = new Map<string, string>();
  const provider: RecordProvider = {
    canRead: async (_ctx, id) => titles.has(id),
    describe: async (_ctx, ids) =>
      ids.flatMap((id) => (titles.has(id) ? [{ id, title: titles.get(id)! }] : [])),
  };
  const add = (title: string) => {
    const id = new Types.ObjectId().toString();
    titles.set(id, title);
    return id;
  };
  return { provider, add, titles };
}

export interface Captured {
  entries: TimelineEntryInput[];
  mail: OutboundMessage[];
}

/**
 * A signed-in caller holding `keys` (scope default ALL) whose timeline and record access are
 * fakes: entries land in `captured.entries`, contacts/companies come from `records`.
 */
export function writeCaller(
  keys: readonly string[],
  records = fakeRecords(),
  scope: Scope = 'ALL',
) {
  const { caller, principal, events } = makeCaller(keys, scope);
  const captured: Captured = { entries: [], mail: [] };
  const ctx: WriteCaller = {
    ...caller,
    records: {
      canRead: async (ref) =>
        ref.type === 'CONTACT' || ref.type === 'COMPANY'
          ? records.provider.canRead(caller, ref.id)
          : false,
      describe: async (refs) => {
        const out: RecordRef[] = [];
        for (const ref of refs) {
          const [row] = await records.provider.describe(caller, [ref.id]);
          if (row && (ref.type === 'CONTACT' || ref.type === 'COMPANY'))
            out.push({ ...ref, title: row.title });
        }
        return out;
      },
    },
    timeline: {
      add: async (entry) => {
        captured.entries.push(entry);
        return {
          ...entry,
          id: 'x',
          actorId: principal.id,
          actorName: 'x',
          meta: {},
          at: new Date(),
        } as never;
      },
      addMany: async (list) => {
        captured.entries.push(...list);
        return list.length;
      },
    },
  };
  return { ctx, principal, events, captured, records };
}

/** Deps with a fixed clock, a mail sink and an email for every contact. */
export function fakeDeps(
  now: Date,
  captured: Captured,
  overrides: Partial<TicketDeps> = {},
): TicketDeps & { clock: { now: Date } } {
  const clock = { now };
  return {
    users: { describe: async () => [], refsOf: async () => [], refOf: async () => null },
    contacts: {
      emailsFor: async (ids) =>
        ids.map((id) => ({
          contactId: id,
          email: `c${id.slice(-6)}@example.ph`,
          name: 'Ligaya Ramos',
        })),
    },
    mail: {
      send: async (messages) => {
        captured.mail.push(...messages);
        return messages.map(() => new Types.ObjectId().toString());
      },
    },
    appOrigin: () => 'https://crm.test',
    agentRoles: () => ['SUPPORT_AGENT'],
    contactCompany: async () => null,
    now: () => clock.now,
    clock,
    ...overrides,
  };
}

/** The token inside a captured CSAT message body (…/csat/<token>). */
export const tokenIn = (body: string) => /\/csat\/([A-Za-z0-9_-]{43})/.exec(body)?.[1] ?? '';

/** An open-then-closed ticket (fake deps at `closedAt`) and the CSAT token its outbox message holds. */
export async function closedTicketWithToken(closedAt: Date) {
  const records = fakeRecords();
  const w = writeCaller(['tickets:read', 'tickets:write'], records);
  const deps = fakeDeps(closedAt, w.captured);
  const contactId = records.add('Ligaya Ramos');
  const t = await openTicket(
    w.ctx,
    { subject: 'Refund status', description: 'Where is my refund?', contactId, priority: 'NORMAL' },
    deps,
  );
  await closeTicket(w.ctx, { id: t.id, expectedVersion: t.version }, deps);
  const message = w.captured.mail.at(-1)!;
  // Stands in for ctx.customerTimeline: entries land in captured.entries.
  const writer: TimelineWriter = {
    add: async (entry) => {
      w.captured.entries.push(entry);
      return entry as never;
    },
    addMany: async () => 0,
  };
  return { ...w, deps, writer, ticket: t, contactId, message, token: tokenIn(message.bodyText) };
}
