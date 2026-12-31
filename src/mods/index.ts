import type { AppModule } from '../core/module.js';
import { activitiesModule } from './activities/index.js';
import { aiModule } from './ai/index.js';
import { analyticsModule } from './analytics/index.js';
import { auditModule } from './audit/index.js';
import { authModule } from './auth/index.js';
import { campaignsModule } from './campaigns/index.js';
import { companiesModule } from './companies/index.js';
import { contactsModule } from './contacts/index.js';
import { dealsModule } from './deals/index.js';
import { mailModule } from './mail/index.js';
import { rolesModule } from './roles/index.js';
import { searchModule } from './search/index.js';
import { segmentsModule } from './segments/index.js';
import { ticketsModule } from './tickets/index.js';
import { timelineModule } from './timeline/index.js';
import { usersModule } from './users/index.js';

// Module registry: every feature module is registered here, and only here. The order is the
// seed order (plan C section 7: a module comes after the modules it depends on). Frozen after
// slice 0 (Staff-owned).
export const modules: AppModule[] = [
  rolesModule,
  usersModule,
  authModule,
  auditModule,
  timelineModule,
  searchModule,
  companiesModule,
  contactsModule,
  dealsModule,
  activitiesModule,
  mailModule,
  segmentsModule,
  campaignsModule,
  ticketsModule,
  analyticsModule,
  aiModule,
];
