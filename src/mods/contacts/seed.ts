import type { SeedContext } from '../../core/module.js';
import { withTransaction } from '../../core/db/transaction.js';
import { seedId } from '../../shared/seed/seedId.js';
import { SEED_COMPANIES, seedOwner } from '../companies/index.js';
import { ContactModel } from './db/contact.model.js';
import { createdAtOf, SEED_CONTACTS, type SeedContact } from './seed/build.js';
import { contactTokens } from './service/tokens.js';

function document(contact: SeedContact, ownerId: unknown, at: Date) {
  const name = { given: contact.given, family: contact.family };
  return {
    name,
    ...(contact.email ? { email: contact.email } : {}),
    ...(contact.phone ? { phone: contact.phone } : {}),
    jobTitle: contact.jobTitle,
    ...(contact.companyN ? { companyId: seedId(`companies:${contact.companyN}`) } : {}),
    ownerId,
    lifecycle: contact.lifecycle,
    source: contact.source,
    ...(contact.birthDate ? { birthDate: contact.birthDate } : {}),
    gender: contact.gender,
    city: contact.city,
    province: contact.province,
    country: 'PH',
    tags: contact.tags,
    searchTokens: contactTokens({ name, email: contact.email, phone: contact.phone }),
    archived: false,
    version: 1,
    createdAt: at,
    updatedAt: at,
  };
}

/**
 * 120 demo contacts, idempotent: _id = seedId('contacts:<n>'), inserted only when missing. A new
 * row gets CONTACT_CREATED (refs: its company) in the same transaction, written as the owner
 * through ctx.timelineAs and dated at the row's createdAt.
 */
export async function seed(ctx: SeedContext): Promise<void> {
  let created = 0;
  for (const contact of SEED_CONTACTS) {
    const _id = seedId(`contacts:${contact.n}`);
    if (contact.email && (await ContactModel.exists({ email: contact.email, _id: { $ne: _id } }))) {
      ctx.log(`  contact ${contact.n} (email used by another contact, skipped)`);
      continue;
    }
    const owner = seedOwner(contact.owner);
    const at = createdAtOf(contact, ctx.now);
    const company = SEED_COMPANIES.find((c) => c.n === contact.companyN);
    await withTransaction(async (session) => {
      const result = await ContactModel.updateOne(
        { _id },
        { $setOnInsert: document(contact, owner.id, at) },
        { upsert: true, session, timestamps: false },
      );
      if (result.upsertedCount !== 1) return;
      created += 1;
      const title = `${contact.given} ${contact.family}`;
      const refs = company
        ? [
            {
              type: 'COMPANY' as const,
              id: String(seedId(`companies:${company.n}`)),
              title: company.name,
            },
          ]
        : [];
      await ctx.timelineAs(owner.actor).add(
        {
          kind: 'CONTACT_CREATED',
          subject: { type: 'CONTACT', id: String(_id), title },
          refs,
          summary: 'Contact created',
          at,
        },
        { session },
      );
    });
  }
  ctx.log(`  contacts: ${created} created, ${SEED_CONTACTS.length - created} unchanged`);
}
