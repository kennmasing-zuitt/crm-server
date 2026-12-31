import { notFound } from '../../../../core/errors/AppError.js';
import type { Account } from '../../../../generated/graphql.js';
import { UserModel } from '../../db/user.model.js';
import { ACCOUNT_FIELDS, type StoredAccount, toAccount } from '../../dto/account.map.js';

/** The stored account, or NOT_FOUND. */
export async function loadStored(id: string): Promise<StoredAccount> {
  const doc = await UserModel.findById(id).select(ACCOUNT_FIELDS).lean();
  if (!doc) throw notFound('Account');
  return doc;
}

export function toAccounts(docs: readonly StoredAccount[]): Account[] {
  const now = new Date();
  return docs.map((doc) => toAccount(doc, now));
}

export async function getAccount(id: string): Promise<Account> {
  return toAccount(await loadStored(id));
}
