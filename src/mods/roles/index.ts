import type { AppModule } from '../../core/module.js';
import { roleCatalog } from './resolvers/roleCatalog.js';
import { seed } from './seed.js';

export type { Caller, PermissionKey, RoleKey, RoleKind, RolesPort } from './roles.port.js';
export { rolesPort } from './service.js';
export { contactFieldRules, maskContactFields, type ContactPrivateFields } from './fieldRules.js';
export type { ContactFieldRules } from './table.js';
export {
  PERMISSION_KEYS,
  PERMISSIONS,
  permissionsContract,
  ROLE_KEYS,
  ROLES,
  type ScopeLetter,
} from './table.js';

export const rolesModule: AppModule = {
  name: 'roles',
  permissions: [],
  resolvers: { Query: { roleCatalog } },
  seed,
};
