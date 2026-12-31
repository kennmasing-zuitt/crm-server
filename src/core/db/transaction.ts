import mongoose, { type ClientSession } from 'mongoose';

/**
 * Runs `fn` in one MongoDB transaction (the URI must name a replica set). Pass `session` to every query inside.
 * Commits when `fn` resolves, aborts when it throws; transient errors are retried by the driver.
 */
export async function withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

/** True for a unique-index violation (E11000), optionally on a named index. */
export function isDuplicateKey(error: unknown, indexName?: string): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const e = error as { code?: number; message?: string };
  if (e.code !== 11000) return false;
  return indexName ? (e.message ?? '').includes(indexName) : true;
}
