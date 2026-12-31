import type { RecordType } from '../core/ports.js';
import type { SearchProvider } from '../core/providers.js';

/**
 * The search(q) fan-out: one provider per searchable RecordType (contacts, companies, deals,
 * tickets). Each applies its own read key and scope. Frozen in slice 0 (Staff-owned).
 */
export const searchProviders: Partial<Record<RecordType, SearchProvider>> = {};
