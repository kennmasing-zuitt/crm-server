import type { AppModule } from '../../core/module.js';
import { PERMISSION_KEYS } from './permissions.js';
import { roleCatalog } from './resolvers/roleCatalog.js';
import { seed } from './seed.js';

export { PERMISSION_KEYS, PERMISSIONS } from './permissions.js';
export { ROLE_KEYS } from './roleMap.js';
export type { Caller, PermissionKey, RoleKey, RoleKind, RolesPort } from './roles.port.js';
export { rolesPort } from './service.js';

export const rolesModule: AppModule = {
  name: 'roles',
  permissions: PERMISSION_KEYS,
  resolvers: { Query: { roleCatalog } },
  seed,
};
