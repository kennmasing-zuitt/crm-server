import { AppError, type FieldIssue } from '../../../core/errors/AppError.js';
import type { PortCaller } from '../../../core/module.js';
import type { RecordRef, RecordRefInput } from '../../../core/ports.js';
import type { DealRow } from '../dto/deal.map.js';

// Links from a deal to its company and contacts, checked and titled through ctx.records (the
// owning module's port under the caller's own scope): deals never reads those collections.

const invalid = (fields: FieldIssue[]) =>
  new AppError('VALIDATION_ERROR', 'Some fields need attention.', { fields });

/** The company must exist and be readable by the caller. */
export async function checkCompany(ctx: PortCaller, companyId: string): Promise<void> {
  if (await ctx.records.canRead({ type: 'COMPANY', id: companyId })) return;
  throw invalid([{ path: 'input.companyId', rule: 'not_found', message: 'Company not found.' }]);
}

/**
 * Every contact not already on the deal (`kept`) must be readable by the caller. A contact the
 * caller cannot read stays linked when it was linked before (an edit never drops it unseen).
 */
export async function checkContacts(
  ctx: PortCaller,
  contactIds: readonly string[],
  kept: readonly string[] = [],
): Promise<void> {
  const fields: FieldIssue[] = [];
  for (const [i, id] of contactIds.entries()) {
    if (kept.includes(id)) continue;
    if (await ctx.records.canRead({ type: 'CONTACT', id })) continue;
    fields.push({
      path: `input.contactIds.${i}`,
      rule: 'not_found',
      message: 'Contact not found.',
    });
  }
  if (fields.length) throw invalid(fields);
}

/** Contact ids the caller may not read (kept as they are on an edit that cannot see them). */
export async function unreadableContacts(
  ctx: PortCaller,
  contactIds: readonly string[],
): Promise<string[]> {
  const refs = contactIds.map((id): RecordRefInput => ({ type: 'CONTACT', id }));
  const readable = new Set((await ctx.records.describe(refs)).map((ref) => ref.id));
  return contactIds.filter((id) => !readable.has(id));
}

const FALLBACK: Record<'COMPANY' | 'CONTACT', string> = { COMPANY: 'Company', CONTACT: 'Contact' };

/**
 * Timeline refs of a deal: the deal, its company and every linked contact, so the entry shows on
 * each of their timelines. Titles are snapshots through ctx.records; a record the actor cannot
 * read keeps a plain type word as its title (readers see only refs they may read anyway).
 */
export async function timelineRefs(
  ctx: Pick<PortCaller, 'records'>,
  row: Pick<DealRow, '_id' | 'title' | 'companyId' | 'contactIds'>,
): Promise<{ subject: RecordRef; refs: RecordRef[] }> {
  const linked: Array<RecordRefInput & { type: 'COMPANY' | 'CONTACT' }> = [
    { type: 'COMPANY', id: String(row.companyId) },
    ...(row.contactIds ?? []).map((id) => ({ type: 'CONTACT' as const, id: String(id) })),
  ];
  const titles = new Map(
    (await ctx.records.describe(linked)).map((ref) => [`${ref.type}:${ref.id}`, ref.title]),
  );
  const subject: RecordRef = { type: 'DEAL', id: String(row._id), title: row.title };
  const refs = linked.map((ref) => ({
    ...ref,
    title: (titles.get(`${ref.type}:${ref.id}`) ?? FALLBACK[ref.type]).slice(0, 120),
  }));
  return { subject, refs: [subject, ...refs] };
}
