import { AppError, type FieldIssue } from '../../../core/errors/AppError.js';
import { manilaDate } from '../../../shared/time/manila.js';
import type { ActivityKind } from '../db/activity.model.js';

/** How far ahead of the server clock an occurredAt may be (client clocks drift). */
export const CLOCK_SKEW_MS = 2 * 60 * 1000;

/** The kind-specific fields as they are stored. */
export interface KindFields {
  occurredAt: Date;
  durationMin?: number;
  direction?: 'IN' | 'OUT';
  callOutcome?: 'CONNECTED' | 'NO_ANSWER' | 'VOICEMAIL' | 'BUSY';
  dueOn?: string;
  assigneeId?: string;
}

export interface KindInput {
  occurredAt?: Date;
  durationMin?: number;
  direction?: 'IN' | 'OUT';
  callOutcome?: 'CONNECTED' | 'NO_ANSWER' | 'VOICEMAIL' | 'BUSY';
  dueOn?: string;
  assigneeId?: string;
  followUpOn?: string;
}

/** Defaults for a field the input leaves out: now / the caller (log) or the stored value (update). */
export interface KindDefaults {
  occurredAt: Date;
  assigneeId: string;
}

const WITH_DIRECTION: readonly ActivityKind[] = ['EMAIL', 'CALL'];
const WITH_FOLLOW_UP: readonly ActivityKind[] = ['CALL', 'MEETING'];

const issue = (field: string, rule: string, message: string): FieldIssue => ({
  path: `input.${field}`,
  rule,
  message,
});

export function invalid(fields: FieldIssue[]): AppError {
  return new AppError('VALIDATION_ERROR', 'Some fields need attention.', { fields });
}

/**
 * LogActivityInput / UpdateActivityInput kind rules (SDL): direction for EMAIL/CALL (default OUT),
 * callOutcome required for CALL, dueOn required for TASK, assigneeId for TASK, occurredAt not in
 * the future and not given for a TASK (its occurredAt is the creation instant), followUpOn for
 * CALL/MEETING today or later (Manila). Every broken rule is reported at once.
 */
export function kindFields(
  kind: ActivityKind,
  input: KindInput,
  defaults: KindDefaults,
  now: Date,
): KindFields {
  const issues: FieldIssue[] = [];
  const only = (field: keyof KindInput, kinds: readonly ActivityKind[]) => {
    if (input[field] !== undefined && !kinds.includes(kind)) {
      issues.push(issue(field, 'kind', `Only for ${kinds.join(' or ')}.`));
    }
  };
  only('direction', WITH_DIRECTION);
  only('callOutcome', ['CALL']);
  only('dueOn', ['TASK']);
  only('assigneeId', ['TASK']);
  only('followUpOn', WITH_FOLLOW_UP);
  if (kind === 'TASK' && input.occurredAt !== undefined) {
    issues.push(issue('occurredAt', 'kind', 'Not kept for a task.'));
  }
  if (kind === 'CALL' && !input.callOutcome)
    issues.push(issue('callOutcome', 'required', 'Required.'));
  if (kind === 'TASK' && !input.dueOn) issues.push(issue('dueOn', 'required', 'Required.'));
  if (input.occurredAt && input.occurredAt.getTime() > now.getTime() + CLOCK_SKEW_MS) {
    issues.push(issue('occurredAt', 'future', 'Cannot be in the future.'));
  }
  if (input.followUpOn && input.followUpOn < manilaDate(now)) {
    issues.push(issue('followUpOn', 'past', 'Must be today or later.'));
  }
  if (issues.length) throw invalid(issues);

  const fields: KindFields = {
    occurredAt: kind === 'TASK' ? defaults.occurredAt : (input.occurredAt ?? defaults.occurredAt),
  };
  if (input.durationMin !== undefined) fields.durationMin = input.durationMin;
  if (WITH_DIRECTION.includes(kind)) fields.direction = input.direction ?? 'OUT';
  if (kind === 'CALL') fields.callOutcome = input.callOutcome;
  if (kind === 'TASK') {
    fields.dueOn = input.dueOn;
    fields.assigneeId = input.assigneeId ?? defaults.assigneeId;
  }
  return fields;
}
