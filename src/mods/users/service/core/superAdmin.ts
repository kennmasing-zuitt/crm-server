import type { PersonNameData } from '../../../../core/graphql/context.js';
import type { TemporaryPassword } from '../../../../generated/graphql.js';
import { rolesPort } from '../../../roles/index.js';
import { mapDuplicate } from '../admin/duplicate.js';
import { createUserWithTempPassword } from './create.js';

/** Another Super Admin, for the operator script. The temporary password is returned once. */
export async function createSuperAdmin(
  email: string,
  name: PersonNameData,
): Promise<TemporaryPassword> {
  try {
    const roleKey = rolesPort.topRole();
    const created = await createUserWithTempPassword({ email, name, roleKey });
    return created.temporaryPassword;
  } catch (error) {
    throw mapDuplicate(error);
  }
}
