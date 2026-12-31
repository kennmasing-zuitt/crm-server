import type { AppModule } from '../../core/module.js';
import type { AuthPort } from './auth.port.js';
import { authState } from './resolvers/authState.js';
import { beginTotpEnrolment } from './resolvers/beginTotpEnrolment.js';
import { changePassword } from './resolvers/changePassword.js';
import { confirmTotpEnrolment } from './resolvers/confirmTotpEnrolment.js';
import { me } from './resolvers/me.js';
import { setNewPassword } from './resolvers/setNewPassword.js';
import { signIn } from './resolvers/signIn.js';
import { signOut } from './resolvers/signOut.js';
import { signOutEverywhere } from './resolvers/signOutEverywhere.js';
import { verifyTotp } from './resolvers/verifyTotp.js';
import { securitySettings, updateSecuritySettings } from './resolvers/securitySettings.js';
import { seed } from './seed.js';
import { resolveRequest } from './service/resolveRequest.js';
import { endSessionsOf, useSessionHooks } from './service/sessionEnd.js';
import { lockoutPolicy } from './service/settings.js';

export type { AuthPort, RequestIdentity } from './auth.port.js';
export const authPort: AuthPort = {
  resolveRequest,
  endSessions: endSessionsOf,
  useSessionHooks,
  lockoutPolicy,
};

export const authModule: AppModule = {
  name: 'auth',
  permissions: ['security:manage'],
  resolvers: {
    Query: { authState, me, securitySettings },
    Mutation: {
      signIn,
      setNewPassword,
      beginTotpEnrolment,
      confirmTotpEnrolment,
      verifyTotp,
      changePassword,
      signOut,
      signOutEverywhere,
      updateSecuritySettings,
    },
  },
  seed,
};
