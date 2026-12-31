import type { SessionHook } from '../../../core/providers.js';
import { logger } from '../../../core/log/logger.js';
import { SessionModel } from '../db/session.model.js';

// The session hooks (src/compose/sessionHooks.ts: ai forget) are handed to auth once at
// composition (compose/graph.ts -> authPort.useSessionHooks). auth calls them whenever a session
// ends: sign-out, sign-out everywhere, idle or absolute expiry, an epoch bump or a disabled
// account seen on the next request.
let hooks: readonly SessionHook[] = [];

export function useSessionHooks(next: readonly SessionHook[]): void {
  hooks = next;
}

/** Runs every hook for every id. A hook failure is logged and never blocks the sign-out. */
export async function sessionsEnded(ids: readonly string[]): Promise<void> {
  for (const id of ids) {
    for (const hook of hooks) {
      try {
        await hook(id);
      } catch (error) {
        logger.error('session hook failed', { sessionId: id, error });
      }
    }
  }
}

/** Deletes one session and runs the hooks for it. */
export async function endSession(id: unknown): Promise<void> {
  await SessionModel.deleteOne({ _id: id });
  await sessionsEnded([String(id)]);
}

/** Deletes every session of a user (sign out everywhere) and runs the hooks for each. */
export async function endSessionsOf(userId: string): Promise<void> {
  const rows = await SessionModel.find({ userId }).select('_id').lean();
  await SessionModel.deleteMany({ userId });
  await sessionsEnded(rows.map((row) => String(row._id)));
}
