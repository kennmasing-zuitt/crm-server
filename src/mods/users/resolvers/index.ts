import { account } from './account.js';
import { accounts } from './accounts.js';
import { createAccount } from './createAccount.js';
import { issueTemporaryPassword } from './issueTemporaryPassword.js';
import { resetAuthenticator } from './resetAuthenticator.js';
import { setAccountStatus } from './setAccountStatus.js';
import { unlockAccount } from './unlockAccount.js';
import { updateAccount } from './updateAccount.js';

/** Root resolvers of the users module: admin account management. */
export const usersResolvers = {
  Query: { accounts, account },
  Mutation: {
    createAccount,
    updateAccount,
    setAccountStatus,
    issueTemporaryPassword,
    unlockAccount,
    resetAuthenticator,
  },
};
