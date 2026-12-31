import { AppError } from '../../../core/errors/AppError.js';
import { withTransaction } from '../../../core/db/transaction.js';
import { DEAL_LIMITS } from '../db/deal.model.js';
import { loadInScope, updateVersioned, versionConflict } from '../db/repo/load.js';
import { type DealRow, mapDeal } from '../dto/deal.map.js';
import type { UpdateDealData } from '../dto/deals.zod.js';
import { recordDeal, type WriteCtx } from './history.js';
import { checkCompany, checkContacts, unreadableContacts } from './links.js';
import { tokensOf } from './tokens.js';

const FIELD_LABEL: Record<string, string> = {
  title: 'title',
  amount: 'amount',
  companyId: 'company',
  contactIds: 'contacts',
  expectedCloseOn: 'expected close date',
};

const sameSet = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().join() === [...b].sort().join();

/** The contact list after the edit: omitted keeps it; contacts the caller cannot see are kept. */
async function nextContacts(ctx: WriteCtx, current: DealRow, asked: string[] | undefined) {
  const before = (current.contactIds ?? []).map(String);
  if (asked === undefined) return before;
  await checkContacts(ctx, asked, before);
  const hidden = await unreadableContacts(ctx, before);
  const next = [...new Set([...asked, ...hidden])];
  if (next.length > DEAL_LIMITS.contacts) {
    throw new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
      fields: [
        {
          path: 'input.contactIds',
          rule: 'too_big',
          message: `At most ${DEAL_LIMITS.contacts} contacts.`,
        },
      ],
    });
  }
  return next;
}

/**
 * updateDeal: VERSION_CONFLICT on a stale expectedVersion; a new company must be readable; an
 * edit that changes nothing returns the deal as it is (no version bump, no entry). Otherwise one
 * DEAL_UPDATED entry names the changed fields.
 */
export async function updateDeal(ctx: WriteCtx, args: UpdateDealData, now = new Date()) {
  const { id, expectedVersion, input } = args;
  const current = await loadInScope(ctx, 'deals:write', id);
  if (current.version !== expectedVersion) throw versionConflict(current.version);
  if (input.companyId !== String(current.companyId)) await checkCompany(ctx, input.companyId);
  const contactIds = await nextContacts(ctx, current, input.contactIds);
  const fields: string[] = [];
  if (input.title !== current.title) fields.push('title');
  if (input.amount !== current.amount) fields.push('amount');
  if (input.companyId !== String(current.companyId)) fields.push('companyId');
  if (!sameSet(contactIds, (current.contactIds ?? []).map(String))) fields.push('contactIds');
  if (input.expectedCloseOn !== (current.expectedCloseOn ?? null)) fields.push('expectedCloseOn');
  if (!fields.length) return mapDeal(ctx, current, now);
  const set = {
    title: input.title,
    amount: input.amount,
    companyId: input.companyId,
    contactIds,
    searchTokens: tokensOf(input.title),
    ...(input.expectedCloseOn ? { expectedCloseOn: input.expectedCloseOn } : {}),
  };
  const update = input.expectedCloseOn
    ? { $set: set }
    : { $set: set, $unset: { expectedCloseOn: 1 as const } };
  const row = await withTransaction(async (session) => {
    const updated = await updateVersioned(ctx, id, expectedVersion, update, session);
    const summary = `Edited ${fields.map((f) => FIELD_LABEL[f]).join(', ')}`;
    await recordDeal(ctx, 'DEAL_UPDATED', updated, summary, { fields }, session);
    return updated;
  });
  return mapDeal(ctx, row, now);
}
