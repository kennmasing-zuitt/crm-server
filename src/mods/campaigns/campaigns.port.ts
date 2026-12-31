/**
 * Campaigns has no port (plan C section 1): no other module calls it. Kept as a file so the
 * contract has one port file per module. Frozen in slice 0; a change is a Staff PR.
 */
export type CampaignsPort = Record<never, never>;
