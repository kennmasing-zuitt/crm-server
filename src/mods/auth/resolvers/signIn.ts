import type { MutationResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { SignInArgs } from '../dto/auth.zod.js';
import { signIn as run } from '../service/signIn.js';

export const signIn: MutationResolvers['signIn'] = (_parent, args, ctx) =>
  run(ctx, parse(SignInArgs, args).input);
