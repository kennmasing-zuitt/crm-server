import { readFileSync } from 'node:fs';

import type { Types } from 'mongoose';
import { z } from 'zod';

import { seedId } from '../../../shared/seed/seedId.js';
import { addDays, manilaDate, manilaInstant } from '../../../shared/time/manila.js';
import { DEAL_STAGES, type DealStage, LOST_REASONS } from '../db/deal.model.js';
import { tokensOf } from '../service/tokens.js';

// Fixed JSON (deals.json + deal-details.json) resolved against the seed run's `now`, so a fresh
// database always shows 12 stale and 6 follow-up-due deals whatever the date. Ids are
// seedId('deals:<n>'), owners seedId('users:<local>@crm.local'), links seedId('companies:<c>')
// and seedId('contacts:<k>'), the keys s-people's seed uses.

const Forecast = z.object({
  deals: z.array(
    z.object({
      n: z.number().int().min(1),
      amount: z.number().int().min(0),
      stage: z.enum(DEAL_STAGES),
      close: z.tuple([z.number().int(), z.number().int(), z.number().int()]).optional(),
      closedDaysAgo: z.number().int().min(0).optional(),
      lostReason: z.enum(LOST_REASONS).optional(),
    }),
  ),
});
const Details = z.object({
  deals: z.record(
    z.string(),
    z.tuple([
      z.string(),
      z.number().int(),
      z.array(z.number().int()),
      z.string(),
      z.number().int(),
      z.number().int(),
      z.number().int().nullable(),
      z.string().nullable().optional(),
    ]),
  ),
});

const readJson = (name: string) =>
  JSON.parse(readFileSync(new URL(`./${name}`, import.meta.url), 'utf8')) as unknown;

export interface SeedDeal {
  n: number;
  ownerId: Types.ObjectId;
  doc: Record<string, unknown> & {
    _id: Types.ObjectId;
    title: string;
    stage: DealStage;
    createdAt: Date;
    stageChangedAt: Date;
  };
}

/** The first day of the Manila calendar quarter of `today`, moved by months. */
function quarterMonth(today: string, quarterOffset: number, month: number, day: number): string {
  const [y, m] = today.split('-').map(Number) as [number, number];
  const index = Math.floor((m - 1) / 3) * 3 + quarterOffset * 3 + month;
  const year = y + Math.floor(index / 12);
  const mm = String((index % 12) + 1).padStart(2, '0');
  return `${year}-${mm}-${String(day).padStart(2, '0')}`;
}

/** A Manila wall-clock instant `days` before today, never later than now. */
const daysAgoAt = (now: Date, today: string, days: number, time: string) =>
  new Date(Math.min(now.getTime(), manilaInstant(addDays(today, -days), time).getTime()));

export function resolveSeedDeals(now: Date): SeedDeal[] {
  const today = manilaDate(now);
  const details = Details.parse(readJson('deal-details.json')).deals;
  const positions = new Map<DealStage, number>();
  return Forecast.parse(readJson('deals.json')).deals.map((row) => {
    const [title, company, contacts, owner, created, last, followIn, lostNote] =
      details[String(row.n)] ?? [];
    if (title === undefined) throw new Error(`deal-details.json has no deal ${row.n}.`);
    const closed = row.closedDaysAgo !== undefined;
    const closedAt = closed ? daysAgoAt(now, today, row.closedDaysAgo!, '10:00') : undefined;
    const createdAt = daysAgoAt(now, today, created!, '09:00');
    const lastActivityAt = closedAt ?? daysAgoAt(now, today, last!, '15:00');
    const halfway = new Date((createdAt.getTime() + lastActivityAt.getTime()) / 2);
    const stageChangedAt = closedAt ?? (row.stage === 'LEAD' ? createdAt : halfway);
    const position = (positions.get(row.stage) ?? 0) + 1;
    positions.set(row.stage, position);
    const ownerId = seedId(`users:${owner}@crm.local`);
    const doc = {
      _id: seedId(`deals:${row.n}`),
      title,
      amount: row.amount,
      stage: row.stage,
      companyId: seedId(`companies:${company}`),
      contactIds: contacts!.map((k) => seedId(`contacts:${k}`)),
      ownerId,
      expectedCloseOn: row.close
        ? quarterMonth(today, ...row.close)
        : manilaDate(closedAt ?? createdAt),
      ...(closedAt ? { closedAt } : {}),
      ...(row.lostReason ? { lostReason: row.lostReason } : {}),
      ...(lostNote ? { lostNote } : {}),
      ...(followIn !== null && followIn !== undefined
        ? { followUpOn: addDays(today, followIn) }
        : {}),
      lastActivityAt,
      stageChangedAt,
      position,
      searchTokens: tokensOf(title),
      version: 1,
      createdAt,
      updatedAt: stageChangedAt,
    };
    return { n: row.n, ownerId, doc };
  });
}
