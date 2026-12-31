import { createHash } from 'node:crypto';

import { Types } from 'mongoose';

/**
 * A stable ObjectId for seeded document `name` (e.g. 'users:rep@crm.local', 'deals:12'): the
 * first 12 bytes of SHA-256(name). Seeds upsert by it, so running a seed twice changes nothing
 * and a seeded record keeps its id across fresh databases (fixed JSON can reference it).
 */
export function seedId(name: string): Types.ObjectId {
  if (!name) throw new Error('seedId needs a name.');
  return new Types.ObjectId(createHash('sha256').update(name, 'utf8').digest().subarray(0, 12));
}
