import { z } from 'zod';

import { MAX_CENTAVOS } from '../../../shared/money.js';
import {
  dateOnly,
  expectedVersion,
  objectId,
  optionalObjectId,
  optionalText,
  text,
} from '../../../shared/validation/fields.js';
import { DEAL_LIMITS, DEAL_STAGES, LOST_REASONS, OPEN_STAGES } from '../db/deal.model.js';

// Limits from the SDL descriptions (deals.graphql). GraphQL sends null for an omitted optional
// argument; every optional field below maps null to undefined unless it says otherwise.

const nullish = (v: unknown) => (v === null ? undefined : v);

const amount = z
  .number()
  .int({ message: 'Whole centavos only.' })
  .min(0)
  .max(MAX_CENTAVOS, { message: 'At most ₱100,000,000,000.00.' });

/** A calendar date in a sane window (a typo like 20027 is refused, not stored). */
const businessDate = dateOnly.refine((d) => d >= '2000-01-01' && d <= '2099-12-31', {
  message: 'Use a date between 2000 and 2099.',
});

const contactIds = z
  .array(objectId)
  .max(DEAL_LIMITS.contacts, { message: `At most ${DEAL_LIMITS.contacts} contacts.` })
  .transform((ids) => [...new Set(ids)]);

const openStage = z.enum(OPEN_STAGES, { message: 'A new deal starts in an open stage.' });

export const CreateDealArgs = z.object({
  input: z.object({
    title: text(DEAL_LIMITS.title),
    amount,
    stage: z.preprocess((v) => v ?? 'LEAD', openStage),
    companyId: objectId,
    contactIds: z.preprocess((v) => v ?? [], contactIds),
    ownerId: optionalObjectId,
    expectedCloseOn: z.preprocess(nullish, businessDate.optional()),
  }),
});
export type CreateDealData = z.output<typeof CreateDealArgs>['input'];

/** contactIds omitted or null keeps the current list; expectedCloseOn null clears it. */
export const UpdateDealArgs = z.object({
  id: objectId,
  expectedVersion,
  input: z.object({
    title: text(DEAL_LIMITS.title),
    amount,
    companyId: objectId,
    contactIds: z.preprocess(nullish, contactIds.optional()),
    expectedCloseOn: z.preprocess((v) => v ?? null, businessDate.nullable()),
  }),
});
export type UpdateDealData = z.output<typeof UpdateDealArgs>;

export const MoveDealArgs = z.object({
  id: objectId,
  stage: z.enum(DEAL_STAGES),
  beforeId: optionalObjectId,
  expectedVersion,
  lostReason: z.preprocess(nullish, z.enum(LOST_REASONS).optional()),
  lostNote: optionalText(DEAL_LIMITS.lostNote),
  closedOn: z.preprocess(nullish, businessDate.optional()),
});
export type MoveDealData = z.output<typeof MoveDealArgs>;

export const SetFollowUpArgs = z.object({
  id: objectId,
  on: businessDate,
  note: optionalText(DEAL_LIMITS.followUpNote),
});

export const IdArgs = z.object({ id: objectId });

export const ReassignDealArgs = z.object({ id: objectId, ownerId: objectId });

export const PipelineArgs = z.object({
  scope: z.preprocess((v) => v ?? 'MINE', z.enum(['MINE', 'TEAM', 'ALL'])),
});

export const DEALS_PAGE_DEFAULT = 20;
export const DEALS_PAGE_MAX = 50;

export const DealsArgs = z.object({
  filter: z.preprocess(
    (v) => v ?? {},
    z.object({
      stale: z.preprocess(nullish, z.boolean().optional()),
      followUpDue: z.preprocess(nullish, z.boolean().optional()),
      companyId: optionalObjectId,
      contactId: optionalObjectId,
      ownerId: optionalObjectId,
      stage: z.preprocess(nullish, z.enum(DEAL_STAGES).optional()),
    }),
  ),
  cursor: z.preprocess(nullish, z.string().max(80).optional()),
  first: z.preprocess((v) => v ?? DEALS_PAGE_DEFAULT, z.number().int().min(1).max(DEALS_PAGE_MAX)),
});
export type DealsFilter = z.output<typeof DealsArgs>['filter'];
