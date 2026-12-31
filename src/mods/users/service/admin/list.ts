import type { AccountPage } from '../../../../generated/graphql.js';
import { UserModel } from '../../db/user.model.js';
import { ACCOUNT_FIELDS } from '../../dto/account.map.js';
import type { AccountsInput } from '../../dto/users.zod.js';
import { toAccounts } from './load.js';

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SEARCHED = ['email', 'name.given', 'name.middle', 'name.family'];

/** Every word of the search must appear in the email or a part of the name. */
function searchFilter(search: string | undefined) {
  const words = (search ?? '').split(/\s+/).filter(Boolean).slice(0, 5);
  return words.map((word) => {
    const pattern = new RegExp(escapeRegExp(word), 'i');
    return { $or: SEARCHED.map((field) => ({ [field]: pattern })) };
  });
}

/** Accounts by family name. Every admin role reads every account (users:read). */
export async function listAccounts(input: AccountsInput): Promise<AccountPage> {
  const { filter, page, pageSize } = input;
  const words = searchFilter(filter.search);
  const query = {
    ...(filter.roleKey ? { roleKey: filter.roleKey } : {}),
    ...(filter.status ? { status: filter.status } : {}),
    ...(words.length ? { $and: words } : {}),
  };
  const [docs, total] = await Promise.all([
    UserModel.find(query)
      .select(ACCOUNT_FIELDS)
      .collation({ locale: 'en', strength: 2 })
      .sort({ 'name.family': 1, 'name.given': 1, _id: 1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean(),
    UserModel.countDocuments(query),
  ]);
  return { items: toAccounts(docs), total, page, pageSize };
}
