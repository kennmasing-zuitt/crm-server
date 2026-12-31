import { AppError } from '../../../core/errors/AppError.js';
import { withTransaction } from '../../../core/db/transaction.js';
import type { Activity as ActivityDto } from '../../../generated/graphql.js';
import { requirePrincipal } from '../../../shared/authz/requirePermission.js';
import { manilaDate } from '../../../shared/time/manila.js';
import { entryLinks, type LinkIds } from './links.js';
import { checkVersion, loadInScope } from './load.js';
import type { WriteCaller } from './log.js';
import { presentOne } from './present.js';
import { invalid } from './rules.js';
import { insertActivity, linksOf, markDone } from './write.js';

const taskState = () => new AppError('TASK_STATE', 'Only an open task can be marked done.');

/**
 * completeTask: marks an open task done (TASK_COMPLETED, a customer touch, on every linked
 * record). followUpOn (today or later, Manila) creates the next open task with the same subject,
 * links and assignee in the same transaction (the follow-up prompt after completing a task).
 */
export async function completeTask(
  ctx: WriteCaller,
  args: { id: string; expectedVersion: number; followUpOn?: string },
  now = new Date(),
): Promise<ActivityDto> {
  const me = requirePrincipal(ctx);
  const row = await loadInScope(ctx, 'activities:write', args.id);
  if (row.kind !== 'TASK' || row.doneAt) throw taskState();
  checkVersion(row, args.expectedVersion);
  if (args.followUpOn && args.followUpOn < manilaDate(now)) {
    throw invalid([{ path: 'followUpOn', rule: 'past', message: 'Must be today or later.' }]);
  }
  const links = await entryLinks(ctx, row.links as LinkIds);
  const done = await withTransaction(async (session) => {
    const doc = await markDone(ctx.timeline, row, links, now, session);
    if (!doc) throw taskState();
    if (args.followUpOn) {
      const next = {
        kind: 'TASK' as const,
        subject: doc.subject,
        body: '',
        occurredAt: now,
        dueOn: args.followUpOn,
        assigneeId: String(doc.assigneeId),
        ownerId: me.id,
        links: linksOf(doc.links as LinkIds),
      };
      await insertActivity(ctx.timeline, next, links, session);
    }
    return doc;
  });
  return presentOne(ctx, done);
}
