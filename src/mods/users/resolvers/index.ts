import { account } from './account.js';
import { accounts } from './accounts.js';
import { changeAccountRole } from './changeAccountRole.js';
import { createAccount } from './createAccount.js';
import { issueTemporaryPassword } from './issueTemporaryPassword.js';
import { assignableOwners, supportAgents } from './options.js';
import { resetTotp } from './resetTotp.js';
import { setAccountStatus } from './setAccountStatus.js';
import { unlockAccount } from './unlockAccount.js';
import { updateAccount } from './updateAccount.js';

/** Root resolvers of the users module: admin account management and the account pickers. */
export const usersResolvers = {
  Query: { accounts, account, assignableOwners, supportAgents },
  Mutation: {
    createAccount,
    updateAccount,
    changeAccountRole,
    setAccountStatus,
    issueTemporaryPassword,
    unlockAccount,
    resetTotp,
  },
};
