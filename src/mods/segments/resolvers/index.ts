import type { RequestContext } from '../../../core/module.js';
import type { MutationResolvers, QueryResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { CreateArgs, DeleteArgs, IdArgs, PreviewArgs, UpdateArgs } from '../dto/segments.zod.js';
import { getSegment, listSegments, previewSegment } from '../service/read.js';
import { createSegment, deleteSegment, updateSegment } from '../service/write.js';

type Ctx = RequestContext;

export const segmentsQuery: Pick<QueryResolvers<Ctx>, 'segments' | 'segment' | 'previewSegment'> = {
  segments: () => listSegments(),
  segment: (_p, args, ctx) => getSegment(ctx, parse(IdArgs, args).id),
  previewSegment: (_p, args, ctx) => previewSegment(ctx, parse(PreviewArgs, args).rule),
};

export const segmentsMutation: Pick<
  MutationResolvers<Ctx>,
  'createSegment' | 'updateSegment' | 'deleteSegment'
> = {
  createSegment: (_p, args, ctx) => createSegment(ctx, parse(CreateArgs, args).input),
  updateSegment: (_p, args, ctx) => updateSegment(ctx, parse(UpdateArgs, args)),
  deleteSegment: (_p, args, ctx) => deleteSegment(ctx, parse(DeleteArgs, args)),
};
