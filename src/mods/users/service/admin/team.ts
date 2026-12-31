import { AppError } from '../../../../core/errors/AppError.js';
import { rolesPort } from '../../../roles/index.js';

/**
 * Team rule (plan C section 2): Sales Manager and Sales Rep carry a team (T scope = same team);
 * every other role carries none. Returns the team to store, or undefined to leave it unset.
 */
export function teamFor(roleKey: string, team: string | undefined): string | undefined {
  if (rolesPort.hasTeam(roleKey)) {
    if (!team) throw invalidTeam('A team is required for this role.');
    return team;
  }
  if (team) throw invalidTeam('Only Sales Managers and Sales Reps have a team.');
  return undefined;
}

const invalidTeam = (message: string) =>
  new AppError('VALIDATION_ERROR', 'Some fields need attention.', {
    fields: [{ path: 'team', rule: 'invalid', message }],
  });
