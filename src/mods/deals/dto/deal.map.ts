import type { Types } from 'mongoose';

import type { PortCaller } from '../../../core/graphql/context.js';
import type { RecordRef, RecordRefInput } from '../../../core/ports.js';
import type { Deal as DealDto } from '../../../generated/graphql.js';
import { usersPort } from '../../users/index.js';
import type { Deal } from '../db/deal.model.js';
import {
  isFollowUpDue,
  isStale,
  nextActivityOf,
  probabilityOf,
  weightedOf,
} from '../service/rules.js';

/** A deal as read with .lean(). */
export type DealRow = Deal & { _id: Types.ObjectId; createdAt: Date; updatedAt: Date };

/** Owner of a deal whose account no longer resolves (never expected: accounts are not deleted). */
const UNKNOWN_OWNER = 'Unknown user';

const keyOf = (ref: RecordRefInput) => `${ref.type}:${ref.id}`;

/** The pure part: one stored deal to the GraphQL Deal, given the titles the caller may read. */
export function toDeal(
  row: DealRow,
  titles: ReadonlyMap<string, RecordRef>,
  owners: ReadonlyMap<string, string>,
  now: Date,
): DealDto {
  const id = String(row._id);
  const companyId = String(row.companyId);
  const contactIds = (row.contactIds ?? []).map(String);
  const ownerId = String(row.ownerId);
  return {
    id,
    title: row.title,
    amount: row.amount,
    stage: row.stage,
    probability: probabilityOf(row.stage),
    weighted: weightedOf(row.amount, row.stage),
    companyId,
    company: titles.get(`COMPANY:${companyId}`) ?? null,
    contactIds,
    contacts: contactIds.flatMap((c) => titles.get(`CONTACT:${c}`) ?? []),
    owner: { id: ownerId, name: owners.get(ownerId) ?? UNKNOWN_OWNER },
    expectedCloseOn: row.expectedCloseOn ?? null,
    closedAt: row.closedAt ?? null,
    lostReason: row.lostReason ?? null,
    lostNote: row.lostNote ?? null,
    followUpOn: row.followUpOn ?? null,
    followUpNote: row.followUpNote ?? null,
    followUpDue: isFollowUpDue(row.stage, row.followUpOn, now),
    stale: isStale(row.stage, row.lastActivityAt, now),
    nextActivity: nextActivityOf(row, now),
    lastActivityAt: row.lastActivityAt,
    stageChangedAt: row.stageChangedAt,
    position: row.position,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Deals for the caller: company and contact titles through ctx.records (so a record outside the
 * caller's own scope shows as null / is left out), owners through usersPort. Three lookups for
 * the whole list, whatever its length.
 */
export async function mapDeals(
  ctx: PortCaller,
  rows: readonly DealRow[],
  now = new Date(),
): Promise<DealDto[]> {
  if (!rows.length) return [];
  const linked = new Map<string, RecordRefInput>();
  for (const row of rows) {
    const company: RecordRefInput = { type: 'COMPANY', id: String(row.companyId) };
    linked.set(keyOf(company), company);
    for (const contactId of row.contactIds ?? []) {
      const contact: RecordRefInput = { type: 'CONTACT', id: String(contactId) };
      linked.set(keyOf(contact), contact);
    }
  }
  const [described, people] = await Promise.all([
    ctx.records.describe([...linked.values()]),
    usersPort.refsOf([...new Set(rows.map((row) => String(row.ownerId)))]),
  ]);
  const titles = new Map(described.map((ref) => [keyOf(ref), ref]));
  const owners = new Map(people.map((person) => [person.id, person.name]));
  return rows.map((row) => toDeal(row, titles, owners, now));
}

export async function mapDeal(ctx: PortCaller, row: DealRow, now = new Date()): Promise<DealDto> {
  const [deal] = await mapDeals(ctx, [row], now);
  return deal!;
}
