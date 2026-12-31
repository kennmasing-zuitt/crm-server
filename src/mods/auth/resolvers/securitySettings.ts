import type { MutationResolvers, QueryResolvers } from '../../../generated/graphql.js';
import { parse } from '../../../shared/validation/parse.js';
import { UpdateSecuritySettingsArgs } from '../dto/auth.zod.js';
import { getSettings, updateSettings } from '../service/settings.js';

export const securitySettings: QueryResolvers['securitySettings'] = () => getSettings();

export const updateSecuritySettings: MutationResolvers['updateSecuritySettings'] = (
  _parent,
  args,
  ctx,
) => {
  const { input, expectedVersion, stepUpCode } = parse(UpdateSecuritySettingsArgs, args);
  return updateSettings(ctx, input, expectedVersion, stepUpCode);
};
