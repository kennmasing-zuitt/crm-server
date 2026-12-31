import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';

import { makeUser } from '../../../test/factories/users.js';
import { useTestDb } from '../../../test/harness.js';
import { UserModel } from '../db/user.model.js';
import { usersPort } from '../index.js';

// usersPort.refOf / refsOf: the UserRef {id, name} of a record's owner, assignee or author.
useTestDb();

const unknown = () => new Types.ObjectId().toString();

async function person(given: string, family: string, status: 'ACTIVE' | 'DISABLED' = 'ACTIVE') {
  const user = await makeUser({ roleKey: 'SALES_REP', fields: { team: 'NCR', status } });
  await UserModel.updateOne({ _id: user.id }, { name: { given, family } });
  return user.id;
}

describe('usersPort.refOf', () => {
  it('answers exactly {id, name} with the display name, never email, role or team', async () => {
    const id = await person('Carmela', 'Villanueva');
    const ref = await usersPort.refOf(id);
    expect(ref).toEqual({ id, name: 'Carmela Villanueva' });
    expect(Object.keys(ref ?? {}).sort()).toEqual(['id', 'name']);
  });

  it('a disabled account still resolves by name', async () => {
    const id = await person('Ramon', 'Aquino', 'DISABLED');
    expect(await usersPort.refOf(id)).toEqual({ id, name: 'Ramon Aquino' });
  });

  it('null for an unknown or a malformed id', async () => {
    expect(await usersPort.refOf(unknown())).toBeNull();
    expect(await usersPort.refOf('not-an-id')).toBeNull();
    expect(await usersPort.refOf('')).toBeNull();
  });
});

describe('usersPort.refsOf', () => {
  it('first-occurrence order, duplicates once, unknown and malformed ids left out', async () => {
    const ana = await person('Ana', 'Cruz');
    const ben = await person('Benigno', 'Ramos', 'DISABLED');
    const refs = await usersPort.refsOf([ben, unknown(), ana, 'not-an-id', ben]);
    expect(refs).toEqual([
      { id: ben, name: 'Benigno Ramos' },
      { id: ana, name: 'Ana Cruz' },
    ]);
  });

  it('[] for [] and for ids nobody has', async () => {
    expect(await usersPort.refsOf([])).toEqual([]);
    expect(await usersPort.refsOf([unknown(), 'x'])).toEqual([]);
  });
});
