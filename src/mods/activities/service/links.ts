import { AppError } from '../../../core/errors/AppError.js';
import type { PortCaller } from '../../../core/graphql/context.js';
import type { RecordRef, RecordRefInput } from '../../../core/ports.js';
import { notFoundInScope } from '../../../shared/authz/scope.js';

/** An activity's links as stored (ObjectIds) or as parsed input (strings). */
export interface LinkIds {
  contactIds?: readonly unknown[] | null;
  companyId?: unknown;
  dealId?: unknown;
  ticketId?: unknown;
}

/** The record types an activity links to. */
export const LINK_TYPES = ['CONTACT', 'COMPANY', 'DEAL', 'TICKET'] as const;
export type LinkType = (typeof LINK_TYPES)[number];

const LABEL: Record<LinkType, string> = {
  CONTACT: 'Contact',
  COMPANY: 'Company',
  DEAL: 'Deal',
  TICKET: 'Ticket',
};

const keyOf = (ref: RecordRefInput) => `${ref.type}:${ref.id}`;

/** Links as refs: contacts in order, then company, deal, ticket. */
export function linkRefs(links: LinkIds): RecordRefInput[] {
  const refs: RecordRefInput[] = (links.contactIds ?? []).map((id) => ({
    type: 'CONTACT',
    id: String(id),
  }));
  if (links.companyId) refs.push({ type: 'COMPANY', id: String(links.companyId) });
  if (links.dealId) refs.push({ type: 'DEAL', id: String(links.dealId) });
  if (links.ticketId) refs.push({ type: 'TICKET', id: String(links.ticketId) });
  return refs;
}

/**
 * logActivity links: at least one (LINK_REQUIRED), and every one readable by the caller under
 * its own scope (ctx.records). A missing or out-of-scope link is NOT_FOUND (audited SCOPE),
 * never FORBIDDEN. Returns the refs with their titles, in link order.
 */
export async function readableLinks(ctx: PortCaller, links: LinkIds): Promise<RecordRef[]> {
  const refs = linkRefs(links);
  if (!refs.length) {
    throw new AppError('LINK_REQUIRED', 'Link at least one contact, company, deal or ticket.');
  }
  const titled = new Map((await ctx.records.describe(refs)).map((ref) => [keyOf(ref), ref]));
  for (const ref of refs) {
    if (!titled.has(keyOf(ref))) throw await notFoundInScope(ctx, LABEL[ref.type as LinkType], ref);
  }
  return refs.map((ref) => titled.get(keyOf(ref))!);
}

/**
 * Refs for a later entry on an existing activity (update, completion). Every link stays on the
 * entry so each linked record's timeline (and its hooks: lastActivityAt, a deal's open tasks)
 * sees it, even a record the caller can no longer read; such a link carries its type as title.
 */
export async function entryLinks(ctx: PortCaller, links: LinkIds): Promise<RecordRef[]> {
  const refs = linkRefs(links);
  const titled = new Map((await ctx.records.describe(refs)).map((ref) => [keyOf(ref), ref]));
  return refs.map(
    (ref) => titled.get(keyOf(ref)) ?? { ...ref, title: LABEL[ref.type as LinkType] },
  );
}

/** The ActivityLinks DTO: only the links in `readable` (keys TYPE:id), titled from it. */
export function visibleLinks(links: LinkIds, readable: ReadonlyMap<string, RecordRef>) {
  const pick = (type: LinkType, id: unknown) =>
    id ? (readable.get(`${type}:${String(id)}`) ?? null) : null;
  return {
    contacts: (links.contactIds ?? [])
      .map((id) => pick('CONTACT', id))
      .filter((ref): ref is RecordRef => ref !== null),
    company: pick('COMPANY', links.companyId),
    deal: pick('DEAL', links.dealId),
    ticket: pick('TICKET', links.ticketId),
  };
}

export { keyOf as refKey };
