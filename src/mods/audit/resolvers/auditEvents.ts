import type { QueryResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { AuditEventsArgs } from '../dto/audit.zod.js';
import { findEvents } from '../service/query.js';

export const auditEvents: QueryResolvers['auditEvents'] = (_parent, args) => {
  const { filter, ...paging } = parse(AuditEventsArgs, args);
  return findEvents({ kind: 'ALL' }, filter, paging);
};
