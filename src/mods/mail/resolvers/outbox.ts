import type { QueryResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { OutboxArgs } from '../dto/outbox.zod.js';
import { listOutbox } from '../service/outbox.js';

export const outbox: QueryResolvers['outbox'] = (_p, args, ctx) =>
  listOutbox(ctx, parse(OutboxArgs, args));
