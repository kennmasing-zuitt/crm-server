import type { Types } from 'mongoose';

import type { PortCaller } from '../../../core/module.js';
import type { Campaign } from '../../../generated/graphql.js';
import { contactsPort, type ContactsPort } from '../../contacts/index.js';
import { mailPort, type MailPort } from '../../mail/index.js';
import { segmentsPort, type SegmentsPort } from '../../segments/index.js';

/** What campaigns needs from other modules; services take `deps = campaignDeps`. */
export interface CampaignDeps {
  segments: Pick<SegmentsPort, 'canRead' | 'describe' | 'evaluate'>;
  contacts: Pick<ContactsPort, 'emailsFor'>;
  mail: MailPort;
  now: () => Date;
}

export const campaignDeps: CampaignDeps = {
  segments: segmentsPort,
  contacts: contactsPort,
  mail: mailPort,
  now: () => new Date(),
};

export interface CampaignRow {
  _id: Types.ObjectId;
  name: string;
  segmentId: Types.ObjectId;
  subject: string;
  bodyText: string;
  status: Campaign['status'];
  recipientCount?: number | null;
  queuedAt?: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

/** Shown when the segment was deleted after the campaign was written (never expected). */
export const MISSING_SEGMENT = 'Deleted segment';

/** Complete Campaign DTOs with the segment's current name. */
export async function toCampaigns(
  ctx: PortCaller,
  rows: readonly CampaignRow[],
  deps: Pick<CampaignDeps, 'segments'>,
): Promise<Campaign[]> {
  if (!rows.length) return [];
  const names = await deps.segments.describe(ctx, [
    ...new Set(rows.map((r) => String(r.segmentId))),
  ]);
  const byId = new Map(names.map((n) => [n.id, n.title]));
  return rows.map((row) => ({
    id: String(row._id),
    name: row.name,
    segmentId: String(row.segmentId),
    segmentName: byId.get(String(row.segmentId)) ?? MISSING_SEGMENT,
    subject: row.subject,
    bodyText: row.bodyText,
    status: row.status,
    recipientCount: row.recipientCount ?? null,
    queuedAt: row.queuedAt ?? null,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}
