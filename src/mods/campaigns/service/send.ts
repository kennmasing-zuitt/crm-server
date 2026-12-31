import type { ClientSession } from 'mongoose';

import { AppError } from '../../../core/errors/AppError.js';
import { withTransaction } from '../../../core/db/transaction.js';
import type { PortCaller, RequestContext, TimelineWriter } from '../../../core/module.js';
import type { Campaign } from '../../../generated/graphql.js';
import type { ContactEmail } from '../../contacts/index.js';
import { CampaignModel, MAX_RECIPIENTS } from '../db/campaign.model.js';
import { loadCampaign, notDraft, stale } from './campaigns.js';
import { type CampaignDeps, campaignDeps, type CampaignRow, toCampaigns } from './deps.js';

const empty = () =>
  new AppError('SEGMENT_EMPTY', 'No contact in this segment has an email address.');
const tooMany = () =>
  new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
    fields: [
      {
        path: 'id',
        rule: 'too_big',
        message: `More than ${MAX_RECIPIENTS.toLocaleString('en-PH')} recipients. Narrow the segment.`,
      },
    ],
  });

/**
 * Queues one DRAFT campaign to its recipients inside `session`: compare-and-set DRAFT -> QUEUED
 * (with the recipient count and time), one HELD outbox message per recipient through the mail
 * port, and one CAMPAIGN_SENT entry per recipient (refs = contact + campaign). The caller owns
 * the transaction; the send seed reuses this.
 */
export async function queue(
  row: CampaignRow,
  recipients: readonly ContactEmail[],
  timeline: TimelineWriter,
  deps: Pick<CampaignDeps, 'mail'>,
  now: Date,
  session: ClientSession,
): Promise<CampaignRow | null> {
  const next = await CampaignModel.findOneAndUpdate(
    { _id: row._id, version: row.version, status: 'DRAFT' },
    {
      $set: { status: 'QUEUED', recipientCount: recipients.length, queuedAt: now, updatedAt: now },
      $inc: { version: 1 },
    },
    { returnDocument: 'after', session, timestamps: false, runValidators: true },
  ).lean<CampaignRow>();
  if (!next) return null;
  const id = String(row._id);
  await deps.mail.send(
    recipients.map((r) => ({
      to: r.email,
      toContactId: r.contactId,
      subject: row.subject,
      bodyText: row.bodyText,
      source: { kind: 'CAMPAIGN' as const, id },
    })),
    { session },
  );
  const subject = { type: 'CAMPAIGN' as const, id, title: row.name };
  await timeline.addMany(
    recipients.map((r) => ({
      kind: 'CAMPAIGN_SENT',
      subject,
      refs: [{ type: 'CONTACT' as const, id: r.contactId, title: r.name.slice(0, 120) || r.email }],
      summary: 'Campaign email queued',
      at: now,
    })),
    { session },
  );
  return next;
}

/**
 * sendCampaign [campaigns:send]: evaluates the segment now, snapshots the contacts that have an
 * email (cap 5,000, DECISIONS 13) and queues them in one transaction. DRAFT only.
 */
export async function sendCampaign(
  ctx: PortCaller & Pick<RequestContext, 'timeline'>,
  input: { id: string; expectedVersion: number },
  deps: CampaignDeps = campaignDeps,
): Promise<Campaign> {
  const current = await loadCampaign(ctx, input.id);
  if (current.status !== 'DRAFT') throw notDraft();
  if (current.version !== input.expectedVersion) throw stale(current.version);
  const found = await deps.segments.evaluate(String(current.segmentId), {
    withEmail: true,
    limit: MAX_RECIPIENTS + 1,
  });
  if (!found || found.total === 0) throw empty();
  if (found.total > MAX_RECIPIENTS) throw tooMany();
  const recipients = await deps.contacts.emailsFor(found.contactIds);
  if (!recipients.length) throw empty();
  const row = await withTransaction(async (session) => {
    const now = deps.now();
    const next = await queue(current, recipients, ctx.timeline, deps, now, session);
    if (next) return next;
    const fresh = await loadCampaign(ctx, input.id);
    throw fresh.status !== 'DRAFT' ? notDraft() : stale(fresh.version);
  });
  return (await toCampaigns(ctx, [row], deps))[0]!;
}
