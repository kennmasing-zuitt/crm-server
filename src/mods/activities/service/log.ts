import type { RequestContext } from '../../../core/graphql/context.js';
import { withTransaction } from '../../../core/db/transaction.js';
import type { Activity as ActivityDto } from '../../../generated/graphql.js';
import { requirePrincipal } from '../../../shared/authz/requirePermission.js';
import { rolesPort } from '../../roles/index.js';
import { usersPort } from '../../users/index.js';
import type { LogActivityData } from '../dto/activity.zod.js';
import { readableLinks } from './links.js';
import { presentOne } from './present.js';
import { invalid, kindFields } from './rules.js';
import { followUpSubject, insertActivity } from './write.js';

export type WriteCaller = Pick<
  RequestContext,
  | 'requestId'
  | 'principal'
  | 'permissions'
  | 'scopes'
  | 'teamMemberIds'
  | 'audit'
  | 'records'
  | 'timeline'
>;

/**
 * A task assignee other than the caller must be an active account whose role may work on
 * activities (activities:write), or the task could never be completed.
 */
export async function checkAssignee(callerId: string, assigneeId: string): Promise<void> {
  if (assigneeId === callerId) return;
  const user = await usersPort.byId(assigneeId);
  if (!user || user.status !== 'ACTIVE' || !rolesPort.holds(user.roleKey, 'activities:write')) {
    throw invalid([
      {
        path: 'input.assigneeId',
        rule: 'not_eligible',
        message: 'Choose an active person who can work on activities.',
      },
    ]);
  }
}

/**
 * logActivity: one activity plus one timeline entry whose refs are every linked record (the entry
 * shows on each record's timeline), in one transaction. A CALL or MEETING with followUpOn also
 * creates an open TASK due that day, assigned to the caller, with the same links (its own
 * TASK_CREATED entry, same transaction).
 */
export async function logActivity(
  ctx: WriteCaller,
  input: LogActivityData,
  now = new Date(),
): Promise<ActivityDto> {
  const me = requirePrincipal(ctx);
  const fields = kindFields(input.kind, input, { occurredAt: now, assigneeId: me.id }, now);
  if (fields.assigneeId) await checkAssignee(me.id, fields.assigneeId);
  const links = await readableLinks(ctx, input.links);
  const row = await withTransaction(async (session) => {
    const data = {
      ...fields,
      kind: input.kind,
      subject: input.subject,
      body: input.body,
      ownerId: me.id,
      links: input.links,
    };
    const created = await insertActivity(ctx.timeline, data, links, session);
    if (input.followUpOn) {
      const task = {
        kind: 'TASK' as const,
        subject: followUpSubject(input.subject),
        body: '',
        occurredAt: now,
        dueOn: input.followUpOn,
        assigneeId: me.id,
        ownerId: me.id,
        links: input.links,
      };
      await insertActivity(ctx.timeline, task, links, session);
    }
    return created;
  });
  return presentOne(ctx, row);
}
