import type { RequestContext } from '../../../../core/graphql/context.js';
import type { CreateAccountResult } from '../../../../generated/graphql.js';
import { UserModel } from '../../db/user.model.js';
import type { CreateAccountArgsData } from '../../dto/users.zod.js';
import { createUserWithTempPassword } from '../core/create.js';
import { actorId, assertCanManage, stepUpFor } from './authorize.js';
import { emailTaken, mapDuplicate } from './duplicate.js';
import { getAccount } from './load.js';
import { teamFor } from './team.js';
import { compact } from './values.js';

/**
 * Creates an account with a temporary password; the clear value is in the result once.
 * Rank rule on the new role; an admin-kind role needs the caller's step-up code.
 */
export async function createAccount(
  ctx: RequestContext,
  { input, stepUpCode }: CreateAccountArgsData,
): Promise<CreateAccountResult> {
  await assertCanManage(ctx, { roleKey: input.roleKey });
  const team = teamFor(input.roleKey, input.team);
  await stepUpFor(ctx, [input.roleKey], stepUpCode);
  if (await UserModel.exists({ email: input.email })) throw emailTaken();
  const created = await createUserWithTempPassword({
    email: input.email,
    name: compact(input.name),
    roleKey: input.roleKey,
    team,
    createdBy: actorId(ctx),
  }).catch((error: unknown) => {
    throw mapDuplicate(error);
  });
  return { account: await getAccount(created.id), temporaryPassword: created.temporaryPassword };
}
