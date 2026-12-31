import type { ClientSession } from 'mongoose';

import type { PortCaller } from '../../../core/graphql/context.js';
import { notFoundInScope, ownerInScope } from '../../../shared/authz/scope.js';
import { ContactModel } from '../db/contact.model.js';
import { CONTACT_FIELDS, type ContactRow } from '../dto/contact.map.js';

export type ContactKey = 'contacts:read' | 'contacts:write';

/**
 * One contact inside the caller's scope of `key` (archived included), or NOT_FOUND audited as
 * SCOPE: an id outside the scope is indistinguishable from an unknown one (graft 8).
 */
export async function loadContact(
  ctx: PortCaller,
  id: string,
  key: ContactKey,
  session?: ClientSession,
): Promise<ContactRow> {
  const row = await ContactModel.findById(id)
    .select(CONTACT_FIELDS)
    .session(session ?? null)
    .lean<ContactRow>();
  if (!row || !(await ownerInScope(ctx, key, String(row.ownerId)))) {
    throw await notFoundInScope(ctx, 'Contact', { type: 'CONTACT', id }, key);
  }
  return row;
}
