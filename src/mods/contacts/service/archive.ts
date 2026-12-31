import { withTransaction } from '../../../core/db/transaction.js';
import type { RequestContext } from '../../../core/graphql/context.js';
import { toContactDto } from '../dto/contact.map.js';
import { assertCompanyReadable, companyRefs } from './company.js';
import { contactRef, loadForWrite, writeAtVersion } from './write.js';

/** archiveContact: never a hard delete; already archived = unchanged (no second entry). */
export async function archiveContact(ctx: RequestContext, id: string, expectedVersion: number) {
  const row = await withTransaction(async (session) => {
    const current = await loadForWrite(ctx, id, expectedVersion, session, { allowArchived: true });
    if (current.archived) return current;
    const updated = await writeAtVersion(
      id,
      expectedVersion,
      { $set: { archived: true } },
      session,
    );
    await ctx.timeline.add(
      {
        kind: 'CONTACT_ARCHIVED',
        subject: contactRef(updated),
        refs: [],
        summary: 'Contact archived',
      },
      { session },
    );
    return updated;
  });
  return toContactDto(ctx, row);
}

/**
 * setContactCompany: companyId null clears the link; the new company must be readable by the
 * caller. CONTACT_COMPANY_CHANGED shows on the contact and on both companies (when readable).
 */
export async function setContactCompany(
  ctx: RequestContext,
  id: string,
  expectedVersion: number,
  companyId: string | undefined,
) {
  await assertCompanyReadable(ctx, companyId, 'companyId');
  const row = await withTransaction(async (session) => {
    const current = await loadForWrite(ctx, id, expectedVersion, session);
    const before = current.companyId ? String(current.companyId) : undefined;
    if (before === companyId) return current;
    const update = companyId ? { $set: { companyId } } : { $unset: { companyId: '' } };
    const updated = await writeAtVersion(id, expectedVersion, update, session);
    const refs = await companyRefs(ctx, [companyId, before]);
    const title = companyId ? refs.find((r) => r.id === companyId)?.title : undefined;
    await ctx.timeline.add(
      {
        kind: 'CONTACT_COMPANY_CHANGED',
        subject: contactRef(updated),
        refs,
        summary: (title ? `Company set to ${title}` : 'Company cleared').slice(0, 200),
        meta: { companyId: companyId ?? null },
      },
      { session },
    );
    return updated;
  });
  return toContactDto(ctx, row);
}
