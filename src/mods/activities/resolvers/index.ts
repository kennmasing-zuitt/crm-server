import type { MutationResolvers, QueryResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import {
  ActivitiesArgs,
  CompleteTaskIn,
  LogActivityIn,
  MyTasksArgs,
  UpdateActivityIn,
} from '../dto/activity.zod.js';
import { completeTask } from '../service/complete.js';
import { listForRecord, myTasks } from '../service/list.js';
import { logActivity } from '../service/log.js';
import { myDay } from '../service/myDay.js';
import { updateActivity } from '../service/update.js';

// Root resolvers: parse the arguments (VALIDATION_ERROR with field paths), then the service.
// The guard has already checked @auth; scope is applied in the services' repository queries.

const activities: QueryResolvers['activities'] = (_p, args, ctx) =>
  listForRecord(ctx, parse(ActivitiesArgs, args));

const myTasksResolver: QueryResolvers['myTasks'] = (_p, args, ctx) =>
  myTasks(ctx, parse(MyTasksArgs, args));

const myDayResolver: QueryResolvers['myDay'] = (_p, _args, ctx) => myDay(ctx);

const logActivityResolver: MutationResolvers['logActivity'] = (_p, args, ctx) =>
  logActivity(ctx, parse(LogActivityIn, args).input);

const updateActivityResolver: MutationResolvers['updateActivity'] = (_p, args, ctx) =>
  updateActivity(ctx, parse(UpdateActivityIn, args));

const completeTaskResolver: MutationResolvers['completeTask'] = (_p, args, ctx) =>
  completeTask(ctx, parse(CompleteTaskIn, args));

export const activitiesResolvers = {
  Query: { activities, myTasks: myTasksResolver, myDay: myDayResolver },
  Mutation: {
    logActivity: logActivityResolver,
    updateActivity: updateActivityResolver,
    completeTask: completeTaskResolver,
  },
};
