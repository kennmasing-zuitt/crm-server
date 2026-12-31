import { Types } from 'mongoose';

import { AppError } from '../../../core/errors/AppError.js';
import type { PortCaller } from '../../../core/module.js';
import type { Campaign } from '../../../generated/graphql.js';
import { notFoundInScope } from '../../../shared/authz/scope.js';
import { CampaignModel } from '../db/campaign.model.js';
import type { CampaignInput } from '../dto/campaigns.zod.js';
import { type CampaignDeps, campaignDeps, type CampaignRow, toCampaigns } from './deps.js';

export const stale = (current: number) =>
  new AppError('VERSION_CONFLICT', 'This campaign changed since you opened it. Reload and retry.', {
    currentVersion: current,
  });
export const notDraft = () =>
  new AppError('CAMPAIGN_STATE', 'This campaign was already sent and cannot change.');

/** campaigns: newest change first (campaigns:read is A for every holder). */
export async function listCampaigns(ctx: PortCaller, deps: CampaignDeps = campaignDeps) {
  const rows = await CampaignModel.find().sort({ updatedAt: -1, _id: -1 }).lean<CampaignRow[]>();
  return toCampaigns(ctx, rows, deps);
}

export async function loadCampaign(ctx: PortCaller, id: string): Promise<CampaignRow> {
  const row = await CampaignModel.findById(id).lean<CampaignRow>();
  if (!row)
    throw await notFoundInScope(ctx, 'Campaign', { type: 'CAMPAIGN', id }, 'campaigns:read');
  return row;
}

export async function getCampaign(ctx: PortCaller, id: string, deps: CampaignDeps = campaignDeps) {
  return (await toCampaigns(ctx, [await loadCampaign(ctx, id)], deps))[0]!;
}

/** The segment must exist (and be readable: every campaigns role holds segments:read). */
async function requireSegment(ctx: PortCaller, segmentId: string, deps: CampaignDeps) {
  if (!(await deps.segments.canRead(ctx, segmentId))) {
    throw new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
      fields: [{ path: 'input.segmentId', rule: 'not_found', message: 'Segment not found.' }],
    });
  }
}

/** createCampaign: a DRAFT. */
export async function createCampaign(
  ctx: PortCaller,
  input: CampaignInput,
  deps: CampaignDeps = campaignDeps,
): Promise<Campaign> {
  await requireSegment(ctx, input.segmentId, deps);
  const doc = await CampaignModel.create({
    ...input,
    segmentId: new Types.ObjectId(input.segmentId),
    status: 'DRAFT',
  });
  return (await toCampaigns(ctx, [doc.toObject() as unknown as CampaignRow], deps))[0]!;
}

/** updateCampaign: DRAFT only (CAMPAIGN_STATE), compare-and-set on version. */
export async function updateCampaign(
  ctx: PortCaller,
  input: { id: string; expectedVersion: number; input: CampaignInput },
  deps: CampaignDeps = campaignDeps,
): Promise<Campaign> {
  const current = await loadCampaign(ctx, input.id);
  if (current.status !== 'DRAFT') throw notDraft();
  if (current.version !== input.expectedVersion) throw stale(current.version);
  await requireSegment(ctx, input.input.segmentId, deps);
  const row = await CampaignModel.findOneAndUpdate(
    { _id: current._id, version: input.expectedVersion, status: 'DRAFT' },
    {
      $set: { ...input.input, segmentId: new Types.ObjectId(input.input.segmentId) },
      $inc: { version: 1 },
    },
    { returnDocument: 'after', runValidators: true },
  ).lean<CampaignRow>();
  if (!row) {
    const now = await loadCampaign(ctx, input.id);
    throw now.status !== 'DRAFT' ? notDraft() : stale(now.version);
  }
  return (await toCampaigns(ctx, [row], deps))[0]!;
}
