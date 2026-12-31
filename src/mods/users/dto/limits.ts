import { USER_LIMITS } from '../db/user.model.js';

/** Input limits of the account pages; the client mirrors them as maxlength. */
export const ACCOUNT_LIMITS = {
  ...USER_LIMITS,
  name: 60,
  suffix: 10,
  reason: 200,
  search: 100,
  team: USER_LIMITS.team,
};
