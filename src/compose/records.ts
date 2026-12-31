import type { RecordType } from '../core/ports.js';
import type { RecordProvider } from '../core/providers.js';

/**
 * RecordType -> the owning module's port (canRead / describe). Behind ctx.records. Written in full
 * in slice 0 once every port exists, then frozen (Staff-owned): no writer adds a line. A type
 * with no provider yet reads as "not readable" and has no title.
 */
export const recordProviders: Partial<Record<RecordType, RecordProvider>> = {};
