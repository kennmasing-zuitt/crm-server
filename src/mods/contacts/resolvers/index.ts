import type { MutationResolvers, QueryResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { toContactDto } from '../dto/contact.map.js';
import {
  ArchiveContactArgs,
  ContactArgs,
  ContactsArgs,
  CreateContactArgs,
  SetContactCompanyArgs,
  UpdateContactArgs,
} from '../dto/contact.zod.js';
import { loadContact } from '../service/access.js';
import { archiveContact, setContactCompany } from '../service/archive.js';
import { listContacts } from '../service/list.js';
import { createContact, updateContact } from '../service/write.js';

const contacts: QueryResolvers['contacts'] = (_parent, args, ctx) =>
  listContacts(ctx, parse(ContactsArgs, args));

const contact: QueryResolvers['contact'] = async (_parent, args, ctx) => {
  const { id } = parse(ContactArgs, args);
  return toContactDto(ctx, await loadContact(ctx, id, 'contacts:read'));
};

const create: MutationResolvers['createContact'] = (_parent, args, ctx) =>
  createContact(ctx, parse(CreateContactArgs, args).input);

const update: MutationResolvers['updateContact'] = (_parent, args, ctx) => {
  const { id, expectedVersion, input } = parse(UpdateContactArgs, args);
  return updateContact(ctx, id, expectedVersion, input);
};

const archive: MutationResolvers['archiveContact'] = (_parent, args, ctx) => {
  const { id, expectedVersion } = parse(ArchiveContactArgs, args);
  return archiveContact(ctx, id, expectedVersion);
};

const setCompany: MutationResolvers['setContactCompany'] = (_parent, args, ctx) => {
  const { id, expectedVersion, companyId } = parse(SetContactCompanyArgs, args);
  return setContactCompany(ctx, id, expectedVersion, companyId);
};

/** Root resolvers of the contacts module. */
export const contactsResolvers = {
  Query: { contacts, contact },
  Mutation: {
    createContact: create,
    updateContact: update,
    archiveContact: archive,
    setContactCompany: setCompany,
  },
};
