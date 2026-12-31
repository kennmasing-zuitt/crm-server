import type { z } from 'zod';

import { AppError, type FieldIssue } from '../../core/errors/AppError.js';

type Issue = z.core.$ZodIssue;

function ruleOf(issue: Issue): string {
  switch (issue.code) {
    case 'too_big':
      return issue.origin === 'string' ? 'too_long' : 'too_big';
    case 'too_small':
      if (issue.origin !== 'string') return 'too_small';
      return Number(issue.minimum) <= 1 ? 'required' : 'too_short';
    case 'invalid_type':
      return issue.input === undefined || issue.input === null ? 'required' : 'invalid';
    case 'custom':
      return typeof issue.params?.rule === 'string' ? issue.params.rule : 'invalid';
    default:
      return 'invalid';
  }
}

function messageOf(issue: Issue, rule: string): string {
  if (issue.code === 'too_big' && rule === 'too_long')
    return `At most ${issue.maximum} characters.`;
  if (issue.code === 'too_small' && rule === 'too_short') {
    return `At least ${issue.minimum} characters.`;
  }
  if (issue.code === 'too_big') return `Must be at most ${issue.maximum}.`;
  if (issue.code === 'too_small' && rule === 'too_small')
    return `Must be at least ${issue.minimum}.`;
  if (rule === 'required') return 'Required.';
  if (issue.code === 'custom' || issue.code === 'invalid_format') return issue.message;
  return 'Not a valid value.';
}

export function toFieldIssues(error: z.ZodError): FieldIssue[] {
  return error.issues.map((issue) => {
    const rule = ruleOf(issue);
    return { path: issue.path.join('.'), rule, message: messageOf(issue, rule) };
  });
}

/**
 * First line of every resolver: `const input = parse(Schema, args)`. Returns the parsed value or
 * throws VALIDATION_ERROR with one entry per broken rule in extensions.fields.
 */
export function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
    fields: toFieldIssues(result.error),
  });
}

/** A custom issue with a machine rule name, for `.superRefine` / `ctx.addIssue`. */
export const issue = (path: (string | number)[], rule: string, message: string) => ({
  code: 'custom' as const,
  path,
  message,
  params: { rule },
});
