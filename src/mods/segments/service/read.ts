import { isValidObjectId, Types } from 'mongoose';

import type { PortCaller } from '../../../core/module.js';
import type { Segment, SegmentPreview } from '../../../generated/graphql.js';
import { notFoundInScope } from '../../../shared/authz/scope.js';
import { SegmentModel } from '../db/segment.model.js';
import type { RuleInput } from '../dto/segments.zod.js';
import type { SegmentEvaluation } from '../segments.port.js';
import { compileRule, type Rule } from './compile.js';
import { type SegmentDeps, segmentDeps, type SegmentRow, toSegments } from './deps.js';

const BY_NAME = { locale: 'en', strength: 2 } as const;
export const PREVIEW_SAMPLE = 10;

/** Compiles and counts: non-archived contacts matching, and the first `limit` ids. */
export async function run(
  rule: Rule,
  options: { limit: number; withEmail?: boolean },
  deps: SegmentDeps = segmentDeps,
) {
  const filter = await compileRule(rule, deps.now(), (test) => deps.contacts.companyIdsWhere(test));
  return deps.contacts.segmentQuery(filter, options);
}

/** segments: every segment, by name (segments:read is A for every holder). */
export async function listSegments(deps: SegmentDeps = segmentDeps): Promise<Segment[]> {
  const rows = await SegmentModel.find()
    .collation(BY_NAME)
    .sort({ name: 1, _id: 1 })
    .lean<SegmentRow[]>();
  return toSegments(rows, deps);
}

export async function loadSegment(ctx: PortCaller, id: string): Promise<SegmentRow> {
  const row = await SegmentModel.findById(id).lean<SegmentRow>();
  if (!row) throw await notFoundInScope(ctx, 'Segment', { type: 'SEGMENT', id }, 'segments:read');
  return row;
}

export async function getSegment(ctx: PortCaller, id: string, deps: SegmentDeps = segmentDeps) {
  const [segment] = await toSegments([await loadSegment(ctx, id)], deps);
  return segment!;
}

/**
 * previewSegment: the count and the first 10 matches by family name, titled through the
 * contacts port under the caller's own contacts scope.
 */
export async function previewSegment(
  ctx: PortCaller,
  rule: RuleInput,
  deps: SegmentDeps = segmentDeps,
): Promise<SegmentPreview> {
  const { total, ids } = await run(rule, { limit: PREVIEW_SAMPLE }, deps);
  const titles = await deps.contacts.describe(ctx, ids);
  return {
    count: total,
    sample: titles.map((t) => ({ type: 'CONTACT', id: t.id, title: t.title })),
  };
}

/**
 * SegmentsPort.evaluate: the saved rule, now. lastCount / lastEvaluatedAt always store the plain
 * contact count, so an email-only evaluation (campaign send) counts once more without the filter.
 */
export async function evaluate(
  segmentId: string,
  options: { limit?: number; withEmail?: boolean } = {},
  deps: SegmentDeps = segmentDeps,
): Promise<SegmentEvaluation | null> {
  if (!isValidObjectId(segmentId)) return null;
  const row = await SegmentModel.findById(segmentId).lean<SegmentRow>();
  if (!row) return null;
  const limit = options.limit ?? 5001;
  const result = await run(row.rule, { limit, withEmail: options.withEmail }, deps);
  const count = options.withEmail ? (await run(row.rule, { limit: 0 }, deps)).total : result.total;
  await SegmentModel.updateOne(
    { _id: new Types.ObjectId(segmentId) },
    { $set: { lastCount: count, lastEvaluatedAt: deps.now() } },
    { timestamps: false },
  );
  return { total: result.total, contactIds: result.ids };
}
