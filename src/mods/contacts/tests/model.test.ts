import { describe, expect, it } from 'vitest';

import { makeContact } from '../../../test/factories/people.js';
import { indexesOf } from '../../../test/factories/indexes.js';
import { useTestDb } from '../../../test/harness.js';
import { ContactModel } from '../db/contact.model.js';

useTestDb();

describe('contacts model', () => {
  it('has the plan C indexes, email unique only where an email exists', async () => {
    expect(await indexesOf(ContactModel)).toEqual(
      expect.arrayContaining([
        { key: 'email', unique: true, partial: true },
        { key: 'searchTokens', unique: false, partial: false },
        { key: 'ownerId,archived,name.family', unique: false, partial: false },
        { key: 'companyId', unique: false, partial: false },
        { key: 'lifecycle,province', unique: false, partial: false },
        { key: 'archived,lastActivityAt,_id', unique: false, partial: false },
        { key: 'archived,createdAt,_id', unique: false, partial: false },
      ]),
    );
  });

  it('refuses a second contact with the same email (any case), allows many without one', async () => {
    const { doc } = await makeContact();
    await expect(makeContact({ email: doc.email!.toUpperCase() })).rejects.toThrow(/E11000/);
    await makeContact({ email: undefined });
    await expect(makeContact({ email: undefined })).resolves.toMatchObject({});
  });

  it('defaults lifecycle, country, archived and version', async () => {
    const { doc } = await makeContact({ lifecycle: undefined });
    expect(doc.lifecycle).toBe('LEAD');
    expect(doc.country).toBe('PH');
    expect(doc.archived).toBe(false);
    expect(doc.version).toBe(1);
  });

  it('refuses unknown fields, bad enums, a non-E.164 phone, a bad date and too many tags', async () => {
    await expect(makeContact({ nickname: 'Jun' } as never)).rejects.toThrow(/nickname/);
    await expect(makeContact({ lifecycle: 'VIP' } as never)).rejects.toThrow(/lifecycle/);
    await expect(makeContact({ phone: '09171234567' })).rejects.toThrow(/phone/);
    await expect(makeContact({ birthDate: '12/25/1990' })).rejects.toThrow(/birthDate/);
    const tags = Array.from({ length: 21 }, (_, i) => `tag${i}`);
    await expect(makeContact({ tags })).rejects.toThrow(/At most 20 tags/);
  });
});
