import type { RequestContext } from '../../../../core/graphql/context.js';
import type { CreateAccountResult } from '../../../../generated/graphql.js';
import { UserModel } from '../../db/user.model.js';
import type { CreateAccountInput } from '../../dto/users.zod.js';
import { createUserWithTempPassword } from '../core/create.js';
import { actorId, assertCanManage } from './authorize.js';
import { emailTaken, mapDuplicate } from './duplicate.js';
import { getAccount } from './load.js';
import { compact } from './values.js';

/** Creates an account with a temporary password; the clear value is in the result once. */
export async function createAccount(
  ctx: RequestContext,
  input: CreateAccountInput,
): Promise<CreateAccountResult> {
  await assertCanManage(ctx, 'users.create', { roleKey: input.roleKey });
  if (await UserModel.exists({ email: input.email })) throw emailTaken();
  const created = await createUserWithTempPassword({
    email: input.email,
    name: compact(input.name),
    roleKey: input.roleKey,
    createdBy: actorId(ctx),
  }).catch((error: unknown) => {
    throw mapDuplicate(error);
  });
  return { account: await getAccount(created.id), temporaryPassword: created.temporaryPassword };
}
