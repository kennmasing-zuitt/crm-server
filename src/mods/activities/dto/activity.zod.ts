import { z } from 'zod';

import { RECORD_TYPES } from '../../../core/ports.js';
import {
  dateOnly,
  instant,
  objectId,
  optionalObjectId,
  optionalText,
  text,
} from '../../../shared/validation/fields.js';
import {
  ACTIVITY_KINDS,
  ACTIVITY_LIMITS,
  CALL_OUTCOMES,
  DIRECTIONS,
} from '../db/activity.model.js';

// Input shapes for the activities root fields (SDL descriptions carry the limits). Kind rules
// (which field belongs to which kind) are checked in service/rules.ts so the messages can name
// the kind.

const nullable = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === null ? undefined : v), schema.optional());

export const PAGE_DEFAULT = 20;
export const PAGE_MAX = 50;

const first = z.preprocess((v) => v ?? PAGE_DEFAULT, z.number().int().min(1).max(PAGE_MAX));
const cursor = nullable(z.string().max(120));

/** Fields shared by LogActivityInput and UpdateActivityInput. */
const editable = {
  subject: text(ACTIVITY_LIMITS.subject),
  body: z.preprocess(
    (v) => (v == null ? '' : v),
    optionalText(ACTIVITY_LIMITS.body).transform((v) => v ?? ''),
  ),
  occurredAt: nullable(instant),
  durationMin: nullable(z.number().int().min(0).max(ACTIVITY_LIMITS.durationMin)),
  direction: nullable(z.enum(DIRECTIONS)),
  callOutcome: nullable(z.enum(CALL_OUTCOMES)),
  dueOn: nullable(dateOnly),
  assigneeId: optionalObjectId,
};

export const LinksIn = z.object({
  contactIds: z.preprocess(
    (v) => v ?? [],
    z
      .array(objectId)
      .transform((ids) => [...new Set(ids)])
      .pipe(
        z.array(z.string()).max(ACTIVITY_LIMITS.contacts, {
          message: `At most ${ACTIVITY_LIMITS.contacts} contacts.`,
        }),
      ),
  ),
  companyId: optionalObjectId,
  dealId: optionalObjectId,
  ticketId: optionalObjectId,
});
export type LinksData = z.output<typeof LinksIn>;

export const LogActivityIn = z.object({
  input: z.object({
    kind: z.enum(ACTIVITY_KINDS),
    ...editable,
    links: LinksIn,
    followUpOn: nullable(dateOnly),
  }),
});
export type LogActivityData = z.output<typeof LogActivityIn>['input'];

export const UpdateActivityIn = z.object({
  id: objectId,
  expectedVersion: z.number().int().min(1),
  input: z.object(editable),
});
export type UpdateActivityData = z.output<typeof UpdateActivityIn>['input'];

export const CompleteTaskIn = z.object({
  id: objectId,
  expectedVersion: z.number().int().min(1),
  followUpOn: nullable(dateOnly),
});

export const ActivitiesArgs = z.object({
  ref: z.object({ type: z.enum(RECORD_TYPES), id: objectId }),
  kinds: nullable(z.array(z.enum(ACTIVITY_KINDS)).max(ACTIVITY_KINDS.length)),
  cursor,
  first,
});

export const MyTasksArgs = z.object({
  open: z.preprocess((v) => v ?? true, z.boolean()),
  cursor,
  first,
});
