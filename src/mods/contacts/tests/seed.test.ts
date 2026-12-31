import { describe, expect, it } from 'vitest';

import type { TimelineEntryInput } from '../../../core/ports.js';
import { fakeSeedContext } from '../../../test/contexts.js';
import { makeContact } from '../../../test/factories/people.js';
import { useTestDb } from '../../../test/harness.js';
import { seedId } from '../../../shared/seed/seedId.js';
import { companiesModule } from '../../companies/index.js';
import { ContactModel } from '../db/contact.model.js';
import { seed as seedContacts } from '../seed.js';

useTestDb();

/** A seed context whose timeline writer records entries (the real writer lives in timeline). */
function recordingContext() {
  const entries: { actor: string | null; entry: TimelineEntryInput }[] = [];
  const { ctx, lines } = fakeSeedContext({
    now: new Date(Date.UTC(2026, 11, 31, 2)),
    timelineAs: (actor) => ({
      add: async (entry) => {
        entries.push({ actor: actor.id, entry });
        return {
          ...entry,
          id: 'x',
          at: entry.at ?? new Date(),
          actorId: actor.id,
          actorName: actor.name,
          refs: [...entry.refs],
          meta: {},
        };
      },
      addMany: async () => 0,
    }),
  });
  return { ctx, entries, lines };
}

const seedBoth = async (ctx: ReturnType<typeof recordingContext>['ctx']) => {
  await companiesModule.seed!(ctx);
  await seedContacts(ctx);
};

describe('companies and contacts seed', () => {
  it('inserts 40 companies and 120 contacts once, each CREATED entry written by the owner', async () => {
    const first = recordingContext();
    await seedBoth(first.ctx);
    const kinds = first.entries.map((e) => e.entry.kind);
    expect(kinds.filter((k) => k === 'COMPANY_CREATED')).toHaveLength(40);
    expect(kinds.filter((k) => k === 'CONTACT_CREATED')).toHaveLength(120);
    const contacts = await ContactModel.find().select('ownerId companyId email').lean();
    expect(contacts).toHaveLength(120);
    const owners = new Map(contacts.map((c) => [String(c._id), String(c.ownerId)]));
    for (const { actor, entry } of first.entries.filter(
      (e) => e.entry.kind === 'CONTACT_CREATED',
    )) {
      expect(actor).toBe(owners.get(entry.subject.id));
    }
    const byOwner = new Map<string, number>();
    for (const c of contacts)
      byOwner.set(String(c.ownerId), (byOwner.get(String(c.ownerId)) ?? 0) + 1);
    expect(byOwner.size).toBe(4);
    expect(Math.min(...byOwner.values())).toBeGreaterThanOrEqual(25);
    expect(contacts.filter((c) => !c.companyId)).toHaveLength(10);
    const second = recordingContext();
    await seedBoth(second.ctx);
    expect(second.entries).toEqual([]);
    expect(second.lines).toEqual([
      '  companies: 0 created, 40 unchanged',
      '  contacts: 0 created, 120 unchanged',
    ]);
  });

  it('skips a seeded contact whose email another contact already holds', async () => {
    const id = seedId('contacts:1');
    const seeded = await ContactModel.findById(id).lean();
    await ContactModel.deleteOne({ _id: id });
    await makeContact({ email: seeded!.email! });
    const { ctx, entries, lines } = recordingContext();
    await seedContacts(ctx);
    expect(lines).toContain('  contact 1 (email used by another contact, skipped)');
    expect(entries).toEqual([]);
    expect(await ContactModel.exists({ _id: id })).toBeNull();
  });
});
