import type { UsersPort } from '../../users.port.js';
import { bootstrapSuperAdmin, bumpSessionEpoch, recordSignIn } from './create.js';
import { checkPassword, setPassword, verifyCredentials } from './credentials.js';
import { activeByRole, byId, describe, teamOf } from './directory.js';
import { getAuthUser } from './read.js';
import { createSuperAdmin } from './superAdmin.js';
import { beginTotpEnrolment, confirmTotpEnrolment, consumeTotp } from './totp.js';

export const usersPort: UsersPort = {
  byId,
  describe,
  teamOf,
  activeByRole,
  getAuthUser,
  verifyCredentials,
  checkPassword,
  setPassword,
  beginTotpEnrolment,
  confirmTotpEnrolment,
  consumeTotp,
  bumpSessionEpoch,
  recordSignIn,
  bootstrapSuperAdmin,
  createSuperAdmin,
};
