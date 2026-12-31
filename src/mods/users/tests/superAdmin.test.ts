import { describe, expect, it } from 'vitest';

import { makeUser } from '../../../test/factories/users.js';
import { useTestDb } from '../../../test/harness.js';
import { UserModel } from '../db/user.model.js';
import { usersPort } from '../index.js';

useTestDb();

describe('createSuperAdmin (operator script)', () => {
  it('adds a Super Admin with a temporary password that must be changed', async () => {
    await makeUser({ roleKey: 'SUPER_ADMIN' });
    const temp = await usersPort.createSuperAdmin('kmasing@crm.local', {
      given: 'Kenneth',
      family: 'Masing',
    });
    expect(temp.value.split('-')).toHaveLength(5);
    const user = await UserModel.findOne({ email: 'kmasing@crm.local' }).lean();
    expect(user).toMatchObject({ roleKey: 'SUPER_ADMIN', mustChangePassword: true });
    expect(user?.totp?.enabledAt).toBeUndefined();
  });

  it('refuses an email that is already used', async () => {
    await makeUser({ fields: { email: 'kmasing.two@crm.local' } });
    const name = { given: 'Kenneth', family: 'Masing' };
    await expect(usersPort.createSuperAdmin('kmasing.two@crm.local', name)).rejects.toMatchObject({
      code: 'EMAIL_TAKEN',
    });
  });
});
