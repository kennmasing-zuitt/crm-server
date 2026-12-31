import type { AppModule } from '../../core/module.js';
import { usersResolvers } from './resolvers/index.js';
import { seed } from './seed.js';

export { usersPort } from './service/core/port.js';
export type {
  AuthUser,
  LockoutPolicy,
  TotpEnrolmentSecret,
  UserSummary,
  UsersPort,
} from './users.port.js';

export const usersModule: AppModule = {
  name: 'users',
  permissions: [
    'users:read',
    'users:manage',
    'users:manage-admins',
    'users:reset-totp',
    'users:unlock',
  ],
  resolvers: usersResolvers,
  seed,
};
