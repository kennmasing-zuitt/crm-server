import type { ClientSession } from 'mongoose';

import { isDuplicateKey } from '../../core/db/transaction.js';
import { manilaYear } from '../time/manila.js';
import { RefCounterModel } from './counter.model.js';
import { buildRef, MAX_REF_SEQUENCE, type RefKind } from './format.js';

export const refCounterId = (kind: RefKind, year: number) => `ref:${kind}:${year}`;

/**
 * One atomic counter write per allocation. A supplied active session is honored: caller aborts
 * roll back both the counter and the record. Call inside withTransaction and pass the session
 * to every related write; publish the reference only after commit. Driver transient retries
 * rerun the WHOLE callback. Unlike Linea, no nontransactional-gap policy is assumed for CRM.
 * Without a session, allocation is autocommit (gaps on later caller failures are possible).
 */
export async function nextRef(
  kind: RefKind,
  now = new Date(),
  session?: ClientSession,
): Promise<string> {
  if (session && !session.inTransaction()) {
    throw new Error('Reference session needs an active transaction.');
  }
  const year = manilaYear(now);
  buildRef(kind, year, 1); // Validate kind and date before any write.
  for (let attempt = 0; ; attempt += 1) {
    try {
      const previous = await RefCounterModel.findOneAndUpdate(
        { _id: refCounterId(kind, year) },
        [
          {
            $set: {
              seq: {
                $cond: [
                  { $lt: [{ $ifNull: ['$seq', 0] }, MAX_REF_SEQUENCE] },
                  { $add: [{ $ifNull: ['$seq', 0] }, 1] },
                  '$seq',
                ],
              },
            },
          },
        ],
        { upsert: true, returnDocument: 'before', updatePipeline: true, session },
      ).lean();
      // At capacity the pipeline is a no-op; buildRef refuses instead of widening the sequence.
      return buildRef(kind, year, (previous?.seq ?? 0) + 1);
    } catch (error) {
      // First-year autocommit upserts may race. Never retry inside an already aborted transaction.
      if (session || !isDuplicateKey(error) || attempt >= 3) throw error;
    }
  }
}
