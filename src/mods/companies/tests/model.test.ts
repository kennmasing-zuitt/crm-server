import { describe, expect, it } from 'vitest';

import { indexesOf } from '../../../test/factories/indexes.js';
import { makeCompany } from '../../../test/factories/people.js';
import { useTestDb } from '../../../test/harness.js';
import { CompanyModel, companyNameNorm } from '../db/company.model.js';

useTestDb();

describe('companies model', () => {
  it('has the plan C indexes', async () => {
    expect(await indexesOf(CompanyModel)).toEqual(
      expect.arrayContaining([
        { key: 'nameNorm', unique: true, partial: false },
        { key: 'searchTokens', unique: false, partial: false },
        { key: 'ownerId,archived', unique: false, partial: false },
        { key: 'archived,lastActivityAt,_id', unique: false, partial: false },
        { key: 'archived,createdAt,_id', unique: false, partial: false },
      ]),
    );
  });

  it('normalises names: case, punctuation and spacing do not make a new company', async () => {
    expect(companyNameNorm('  Ayala Land,  Inc. ')).toBe('ayala land inc');
    await makeCompany({ name: 'Jollibee Foods Corp.' });
    await expect(makeCompany({ name: 'JOLLIBEE  foods corp' })).rejects.toThrow(/E11000/);
  });

  it('keeps nameNorm in step on a rename through an update operator', async () => {
    const { id } = await makeCompany({ name: 'Old Name Trading' });
    await CompanyModel.updateOne({ _id: id }, { $set: { name: 'Bagong Pangalan Co.' } });
    const stored = await CompanyModel.findById(id).lean();
    expect(stored?.nameNorm).toBe('bagong pangalan co');
  });

  it('refuses unknown fields, unknown industries and sizes, and a bad domain', async () => {
    await expect(makeCompany({ tin: '123' } as never)).rejects.toThrow(/tin/);
    await expect(makeCompany({ industry: 'MINING' } as never)).rejects.toThrow(/industry/);
    await expect(makeCompany({ size: 'HUGE' } as never)).rejects.toThrow(/size/);
    await expect(makeCompany({ domain: 'https://x.ph/path' })).rejects.toThrow(/domain/);
  });
});
