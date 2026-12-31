import type { QueryResolvers } from '../../../generated/graphql.js';
import { requirePrincipal } from '../../../shared/authz/requirePermission.js';
import { parse } from '../../../shared/validation/parse.js';
import { ActivityArgs } from '../dto/audit.zod.js';
import { findEvents } from '../service/query.js';

/** The caller's own sign-ins and every change made to their account. The id is never an argument. */
export const myAccountActivity: QueryResolvers['myAccountActivity'] = (_parent, args, ctx) =>
  findEvents({ kind: 'ACCOUNT', userId: requirePrincipal(ctx).id }, {}, parse(ActivityArgs, args));
