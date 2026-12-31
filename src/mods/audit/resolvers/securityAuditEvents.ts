import type { QueryResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { AuditEventsArgs } from '../dto/audit.zod.js';
import { findEvents } from '../service/query.js';

/** Sign-in and account events only: the scope holds whatever category the filter names. */
export const securityAuditEvents: QueryResolvers['securityAuditEvents'] = (_parent, args) => {
  const { filter, ...paging } = parse(AuditEventsArgs, args);
  return findEvents({ kind: 'SECURITY' }, filter, paging);
};
