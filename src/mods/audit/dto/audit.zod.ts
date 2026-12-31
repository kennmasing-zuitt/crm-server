import { z } from 'zod';

import {
  instant,
  optionalObjectId,
  optionalText,
  page,
  pageSize,
} from '../../../shared/validation/fields.js';
import { AUDIT_CATEGORIES, AUDIT_OUTCOMES } from '../db/auditEvent.model.js';

export const ACTION_MAX = 60;
export const AUDIT_PAGE_SIZE = 50;
export const ACTIVITY_PAGE_SIZE = 20;

// GraphQL sends null for an omitted optional input: null and undefined both mean "no filter".
const optional = <S extends z.ZodType>(schema: S) =>
  z.preprocess((v) => (v === null ? undefined : v), schema.optional());

export const AuditFilterInput = z.object({
  from: optional(instant),
  to: optional(instant),
  category: optional(z.enum(AUDIT_CATEGORIES)),
  action: optionalText(ACTION_MAX),
  actorId: optionalObjectId,
  outcome: optional(z.enum(AUDIT_OUTCOMES)),
});
export type AuditFilterData = z.infer<typeof AuditFilterInput>;

export const AuditEventsArgs = z.object({
  filter: z.preprocess((v) => v ?? {}, AuditFilterInput),
  page,
  pageSize: pageSize(AUDIT_PAGE_SIZE),
});

export const ActivityArgs = z.object({ page, pageSize: pageSize(ACTIVITY_PAGE_SIZE) });
