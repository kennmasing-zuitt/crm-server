import type { TimelineHook } from '../core/providers.js';

/**
 * Called after every timeline insert, inside the writer's transaction, in this order (deals,
 * tickets, contacts onTimeline keep lastActivityAt current). Frozen in slice 0 (Staff-owned).
 */
export const timelineHooks: readonly TimelineHook[] = [];
