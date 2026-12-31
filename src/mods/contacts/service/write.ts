import type { ClientSession } from 'mongoose';

import { withTransaction } from '../../../core/db/transaction.js';
import { AppError } from '../../../core/errors/AppError.js';
import type { RequestContext } from '../../../core/graphql/context.js';
import type { RecordRef } from '../../../core/ports.js';
import { requirePrincipal } from '../../../shared/authz/requirePermission.js';
import { displayName } from '../../../shared/person/name.js';
import { assertOwnerEligible } from '../../companies/index.js';
import { ContactModel } from '../db/contact.model.js';
import { CONTACT_FIELDS, type ContactRow, toContactDto } from '../dto/contact.map.js';
import type { ContactForm } from '../dto/contact.zod.js';
import { loadContact } from './access.js';
import { assertCompanyReadable, companyRefs } from './company.js';
import { assertEmailFree, emailTakenOr } from './duplicate.js';
import { contactChanges } from './form.js';

export const WRITE_KEY = 'contacts:write';

export const contactRef = (row: Pick<ContactRow, '_id' | 'name'>): RecordRef => ({
  type: 'CONTACT',
  id: String(row._id),
  title: displayName(row.name).slice(0, 120),
});

export const versionConflict = (current: number) =>
  new AppError('VERSION_CONFLICT', 'This contact was changed by someone else. Reload it.', {
    currentVersion: current,
  });

/** Loads for a write: in scope, at the expected version, not archived. */
export async function loadForWrite(
  ctx: RequestContext,
  id: string,
  expectedVersion: number,
  session: ClientSession,
  { allowArchived = false } = {},
): Promise<ContactRow> {
  const current = await loadContact(ctx, id, WRITE_KEY, session);
  if (current.version !== expectedVersion) throw versionConflict(current.version);
  if (current.archived && !allowArchived)
    throw new AppError('CONFLICT', 'This contact is archived.');
  return current;
}

/** findOneAndUpdate at the expected version (+1), or VERSION_CONFLICT. */
export async function writeAtVersion(
  id: string,
  expectedVersion: number,
  update: Record<string, unknown>,
  session: ClientSession,
): Promise<ContactRow> {
  const updated = await ContactModel.findOneAndUpdate(
    { _id: id, version: expectedVersion },
    { ...update, $inc: { version: 1 } },
    { session, returnDocument: 'after', runValidators: true },
  )
    .select(CONTACT_FIELDS)
    .lean<ContactRow>();
  if (!updated) throw versionConflict(expectedVersion + 1);
  return updated;
}

/** createContact: owner defaults to the caller; CONTACT_CREATED (refs: the company) in the same transaction. */
export async function createContact(ctx: RequestContext, form: ContactForm) {
  const ownerId = form.ownerId ?? requirePrincipal(ctx).id;
  await assertOwnerEligible(ctx, WRITE_KEY, ownerId);
  await assertCompanyReadable(ctx, form.companyId, 'input.companyId');
  const { set } = contactChanges(form, ownerId);
  const refs = await companyRefs(ctx, [form.companyId]);
  try {
    const row = await withTransaction(async (session) => {
      await assertEmailFree(form.email, null, session);
      const [doc] = await ContactModel.create([set], { session });
      const created = doc!.toObject() as ContactRow;
      await ctx.timeline.add(
        { kind: 'CONTACT_CREATED', subject: contactRef(created), refs, summary: 'Contact created' },
        { session },
      );
      return created;
    });
    return toContactDto(ctx, row);
  } catch (error) {
    throw emailTakenOr(error);
  }
}

/** updateContact: full form, optimistic version, CONTACT_UPDATED with the changed field names. */
export async function updateContact(
  ctx: RequestContext,
  id: string,
  expectedVersion: number,
  form: ContactForm,
) {
  try {
    const row = await withTransaction(async (session) => {
      const current = await loadForWrite(ctx, id, expectedVersion, session);
      const ownerId = form.ownerId ?? String(current.ownerId);
      const { set, unset, changed } = contactChanges(form, ownerId, current);
      if (!changed.length) return current;
      if (changed.includes('ownerId')) await assertOwnerEligible(ctx, WRITE_KEY, ownerId);
      if (changed.includes('companyId')) {
        await assertCompanyReadable(ctx, form.companyId, 'input.companyId');
      }
      if (changed.includes('email')) await assertEmailFree(form.email, id, session);
      const updated = await writeAtVersion(
        id,
        expectedVersion,
        { $set: set, $unset: unset },
        session,
      );
      const refs = await companyRefs(ctx, [
        form.companyId,
        current.companyId && String(current.companyId),
      ]);
      await ctx.timeline.add(
        {
          kind: 'CONTACT_UPDATED',
          subject: contactRef(updated),
          refs,
          summary: `Contact updated: ${changed.join(', ')}`.slice(0, 200),
          meta: { fields: changed },
        },
        { session },
      );
      return updated;
    });
    return toContactDto(ctx, row);
  } catch (error) {
    throw emailTakenOr(error);
  }
}
