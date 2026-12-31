import type { QueryResolvers } from '../../../generated/graphql.js';
import { assignableOwners as owners, supportAgents as agents } from '../service/admin/options.js';

export const assignableOwners: QueryResolvers['assignableOwners'] = (_parent, _args, ctx) =>
  owners(ctx);

export const supportAgents: QueryResolvers['supportAgents'] = () => agents();
