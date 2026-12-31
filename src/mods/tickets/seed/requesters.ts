import type { RecordRef, SeedContext } from '../../../core/module.js';
import { contactsPort } from '../../contacts/index.js';

export interface SeedRequester {
  contactId: string;
  companyId: string | null;
  /** Live titles of the contact and its company (SeedContext.describe), in that order. */
  refs: RecordRef[];
}

/**
 * The first `count` seeded contacts in a stable order (family, given name, id), each with its
 * company (contactsPort.companyIdOf) and live titles. The contacts seed runs first (registry
 * order): fewer contacts than tickets, or a contact or company without a title, is a seed bug.
 */
export async function requestersFor(ctx: SeedContext, count: number): Promise<SeedRequester[]> {
  const { ids } = await contactsPort.segmentQuery({}, { limit: count });
  if (ids.length < count) {
    throw new Error(`tickets seed: needs ${count} seeded contacts, found ${ids.length}.`);
  }
  const companies = await Promise.all(ids.map((id) => contactsPort.companyIdOf(id)));
  const wanted = ids.flatMap((id, i) => [
    { type: 'CONTACT' as const, id },
    ...(companies[i] ? [{ type: 'COMPANY' as const, id: companies[i] }] : []),
  ]);
  const titled = await ctx.describe(wanted);
  if (titled.length !== wanted.length) {
    throw new Error(
      `tickets seed: ${wanted.length - titled.length} contact/company titles missing.`,
    );
  }
  const byKey = new Map(titled.map((r) => [`${r.type}:${r.id}`, r]));
  return ids.map((contactId, i) => {
    const companyId = companies[i] ?? null;
    const refs = [byKey.get(`CONTACT:${contactId}`)!];
    if (companyId) refs.push(byKey.get(`COMPANY:${companyId}`)!);
    return { contactId, companyId, refs };
  });
}
