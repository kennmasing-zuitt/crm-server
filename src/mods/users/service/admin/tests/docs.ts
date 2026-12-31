// GraphQL documents and small helpers shared by the admin account tests.
import mongoose, { Types } from 'mongoose';

const ACCOUNT = `id email roleKey roleLabel status name { given family display } totpEnrolled
  mustChangePassword lockedUntil lastSignInAt createdAt`;

export const ACCOUNTS = `query ($filter: AccountFilter, $page: Int, $pageSize: Int) {
  accounts(filter: $filter, page: $page, pageSize: $pageSize) {
    total page pageSize items { ${ACCOUNT} }
  }
}`;
export const ACCOUNT_BY_ID = `query ($id: ID!) { account(id: $id) { ${ACCOUNT} } }`;
export const CREATE = `mutation ($input: CreateAccountInput!) {
  createAccount(input: $input) { account { ${ACCOUNT} } temporaryPassword { value expiresAt } }
}`;
export const UPDATE = `mutation ($id: ID!, $input: UpdateAccountInput!) {
  updateAccount(id: $id, input: $input) { ${ACCOUNT} }
}`;
export const SET_STATUS = `mutation ($id: ID!, $status: AccountStatus!, $reason: String!) {
  setAccountStatus(id: $id, status: $status, reason: $reason) { ${ACCOUNT} }
}`;
export const TEMP_PASSWORD = `mutation ($id: ID!) {
  issueTemporaryPassword(id: $id) { value expiresAt }
}`;
export const UNLOCK = `mutation ($id: ID!) { unlockAccount(id: $id) { ${ACCOUNT} } }`;
export const RESET_TOTP = `mutation ($id: ID!, $reason: String!) {
  resetAuthenticator(id: $id, reason: $reason) { ${ACCOUNT} }
}`;
export const SIGN_IN = `mutation ($email: String!, $password: String!) {
  signIn(input: { email: $email, password: $password }) { stage }
}`;
export const SET_NEW_PASSWORD = `mutation ($p: String!) { setNewPassword(newPassword: $p) { stage } }`;
export const ME = `{ me { id } }`;

export interface AccountData {
  id: string;
  email: string;
  roleKey: string;
  roleLabel: string;
  status: string;
  name: { given: string; family: string; display: string };
  totpEnrolled: boolean;
  mustChangePassword: boolean;
  lockedUntil: string | null;
  lastSignInAt: string | null;
}
export interface TempPasswordData {
  value: string;
  expiresAt: string;
}
export interface CreateData {
  createAccount: { account: AccountData; temporaryPassword: TempPasswordData };
}

export const REASON = 'Nawala ang telepono ng sales rep';

export const accountInput = (email: string, roleKey = 'SALES_REP') => ({
  email,
  name: { given: 'Carmela', family: 'Villanueva' },
  roleKey,
});

export const rawUser = (id: string) =>
  mongoose.connection.collection('users').findOne({ _id: new Types.ObjectId(id) });

export const auditEvents = (filter: Record<string, unknown> = {}) =>
  mongoose.connection.collection('audit_events').find(filter).sort({ at: 1 }).toArray();
