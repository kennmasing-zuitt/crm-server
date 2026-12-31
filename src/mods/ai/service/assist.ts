import { z } from 'zod';

import { AppError } from '../../../core/errors/AppError.js';
import type { RequestContext } from '../../../core/graphql/context.js';
import { notFoundInScope } from '../../../shared/authz/scope.js';
import { objectId, optionalText } from '../../../shared/validation/fields.js';
import { parse } from '../../../shared/validation/parse.js';
import type { ActivitiesPort } from '../../activities/index.js';
import type { TicketsPort } from '../../tickets/index.js';
import { ADAPTERS, type Complete } from '../adapters/index.js';
import { forget, useKey } from './keyStore.js';
import { buildRequest, type Task, THREAD_LIMIT, threadLines, ticketLines } from './prompt.js';

export const INSTRUCTION_MAX = 300;
const REF_TYPES = ['CONTACT', 'COMPANY', 'DEAL', 'TICKET'] as const;
const Ref = z.object({ type: z.enum(REF_TYPES), id: objectId });
const DraftArgs = z.object({ ref: Ref, instruction: optionalText(INSTRUCTION_MAX) });
const SummaryArgs = z.object({ ref: Ref });

export interface AssistDeps {
  activities: Pick<ActivitiesPort, 'threadFor'>;
  tickets: Pick<TicketsPort, 'messagesFor'>;
  /** Default: the provider adapters. */
  adapters?: Readonly<Record<string, Complete>>;
}

type Caller = Pick<
  RequestContext,
  | 'requestId'
  | 'session'
  | 'principal'
  | 'permissions'
  | 'scopes'
  | 'teamMemberIds'
  | 'audit'
  | 'records'
>;

const unavailable = () =>
  new AppError('AI_UNAVAILABLE', 'The AI assistant is unavailable: no key is set.');

async function run(ctx: Caller, task: Task, args: unknown, deps: AssistDeps) {
  const input = parse(task === 'DRAFT' ? DraftArgs : SummaryArgs, args) as z.output<
    typeof DraftArgs
  >;
  const ref = input.ref;
  // Readable first, under the caller's own scope: out of scope looks exactly like unknown.
  if (!(await ctx.records.canRead(ref))) {
    throw await notFoundInScope(ctx, 'Record', ref);
  }
  const sessionId = ctx.session?.id;
  const entry = sessionId ? useKey(sessionId) : undefined;
  if (!sessionId || !entry) throw unavailable();

  const kind = ref.type === 'TICKET' ? 'TICKET' : 'RECORD';
  const lines =
    kind === 'TICKET'
      ? ticketLines(await deps.tickets.messagesFor(ctx, ref.id), task)
      : threadLines(await deps.activities.threadFor(ctx, ref, THREAD_LIMIT));
  if (task === 'SUMMARY' && lines.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
      fields: [{ path: 'ref', rule: 'empty', message: 'This record has no history yet.' }],
    });
  }
  const [described] = await ctx.records.describe([ref]);
  const request = buildRequest({
    task,
    kind,
    title: described?.title ?? ref.type.toLowerCase(),
    lines,
    instruction: input.instruction,
  });
  const complete = (deps.adapters ?? ADAPTERS)[entry.provider]!;
  try {
    return { text: await complete(entry.key, entry.model, request) };
  } catch (error) {
    // A key the provider refuses is dropped: the status turns "unavailable" until a new key.
    if (error instanceof AppError && error.code === 'AI_KEY_REJECTED') forget(sessionId);
    throw error;
  }
}

/** draftReply(ref, instruction): TICKET from its public messages, others from the thread. */
export const draftReply = (ctx: Caller, args: unknown, deps: AssistDeps) =>
  run(ctx, 'DRAFT', args, deps);

/** summarizeRecord(ref): every message (notes marked) or the activity thread. */
export const summarizeRecord = (ctx: Caller, args: unknown, deps: AssistDeps) =>
  run(ctx, 'SUMMARY', args, deps);
