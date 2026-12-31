/**
 * Analytics has no port (plan C section 1): no other module calls it. It reads deals,
 * activities and tickets through their ports. Frozen in slice 0; a change is a Staff PR.
 */
export type AnalyticsPort = Record<never, never>;
