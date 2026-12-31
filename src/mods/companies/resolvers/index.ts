import type { MutationResolvers, QueryResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import {
  ArchiveCompanyArgs,
  CompaniesArgs,
  CompanyArgs,
  CreateCompanyArgs,
  UpdateCompanyArgs,
} from '../dto/company.zod.js';
import { loadCompany } from '../service/access.js';
import { listCompanies } from '../service/list.js';
import { archiveCompany, companyDto, createCompany, updateCompany } from '../service/write.js';

const companies: QueryResolvers['companies'] = (_parent, args, ctx) =>
  listCompanies(ctx, parse(CompaniesArgs, args));

const company: QueryResolvers['company'] = async (_parent, args, ctx) => {
  const { id } = parse(CompanyArgs, args);
  return companyDto(await loadCompany(ctx, id, 'companies:read'));
};

const createCompanyResolver: MutationResolvers['createCompany'] = (_parent, args, ctx) =>
  createCompany(ctx, parse(CreateCompanyArgs, args).input);

const updateCompanyResolver: MutationResolvers['updateCompany'] = (_parent, args, ctx) => {
  const { id, expectedVersion, input } = parse(UpdateCompanyArgs, args);
  return updateCompany(ctx, id, expectedVersion, input);
};

const archiveCompanyResolver: MutationResolvers['archiveCompany'] = (_parent, args, ctx) => {
  const { id, expectedVersion } = parse(ArchiveCompanyArgs, args);
  return archiveCompany(ctx, id, expectedVersion);
};

/** Root resolvers of the companies module. */
export const companiesResolvers = {
  Query: { companies, company },
  Mutation: {
    createCompany: createCompanyResolver,
    updateCompany: updateCompanyResolver,
    archiveCompany: archiveCompanyResolver,
  },
};
