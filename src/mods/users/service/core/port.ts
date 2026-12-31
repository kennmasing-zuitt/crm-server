import type { UsersPort } from '../../users.port.js';
import { bootstrapSuperAdmin, bumpSessionEpoch, recordSignIn } from './create.js';
import { checkPassword, setPassword, verifyCredentials } from './credentials.js';
import { activeByRole, byId, describe, teamOf } from './directory.js';
import { useLockoutPolicy } from './policy.js';
import { byEmail, getAuthUser } from './read.js';
import { refOf, refsOf } from './refs.js';
import { createSuperAdmin } from './superAdmin.js';
import { beginTotpEnrolment, confirmTotpEnrolment, consumeTotp, requireStepUp } from './totp.js';

export const usersPort: UsersPort = {
  byId,
  describe,
  teamOf,
  activeByRole,
  refOf,
  refsOf,
  getAuthUser,
  byEmail,
  verifyCredentials,
  checkPassword,
  setPassword,
  beginTotpEnrolment,
  confirmTotpEnrolment,
  consumeTotp,
  requireStepUp,
  useLockoutPolicy,
  bumpSessionEpoch,
  recordSignIn,
  bootstrapSuperAdmin,
  createSuperAdmin,
};
