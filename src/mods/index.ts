import type { AppModule } from '../core/module.js';
import { auditModule } from './audit/index.js';
import { authModule } from './auth/index.js';
import { rolesModule } from './roles/index.js';
import { searchModule } from './search/index.js';
import { timelineModule } from './timeline/index.js';
import { usersModule } from './users/index.js';

// Module registry: every feature module is registered here, and only here. The order is the
// seed order (a module comes after the modules it depends on).
export const modules: AppModule[] = [
  rolesModule,
  usersModule,
  authModule,
  auditModule,
  timelineModule,
  searchModule,
];
