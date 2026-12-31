import { rolesPort } from '../../roles/index.js';
import { usersPort } from '../../users/index.js';
import type { RequestIdentity } from '../auth.port.js';
import { ANONYMOUS, toPrincipal } from './identity.js';
import { endSession } from './sessionEnd.js';
import { findSessionByToken, touchSession } from './sessions.js';
import { getSettings } from './settings.js';

export async function resolveRequest(token: string | undefined): Promise<RequestIdentity> {
  if (!token) return ANONYMOUS;
  const row = await findSessionByToken(token);
  if (!row) return ANONYMOUS;

  const drop = async () => {
    await endSession(row._id);
    return ANONYMOUS;
  };

  const now = new Date();
  const idleMs = (await getSettings()).idleMinutes * 60_000;
  const idleOut = row.stage === 'FULL' && row.lastSeenAt.getTime() + idleMs <= now.getTime();
  if (row.absoluteExpiresAt <= now || idleOut) return drop();

  // Loaded on every request: a disabled account or a bumped epoch ends the session at once.
  const user = await usersPort.getAuthUser(String(row.userId));
  if (!user || user.status !== 'ACTIVE' || row.epoch < user.sessionEpoch) return drop();
  await touchSession(row._id, row.lastSeenAt, now);

  const session = { id: String(row._id), userId: user.id, stage: row.stage };
  if (row.stage !== 'FULL') return { ...ANONYMOUS, session };
  return {
    session,
    principal: toPrincipal(user),
    permissions: new Set(rolesPort.permissionsFor(user.roleKey)),
    scopes: rolesPort.scopesFor(user.roleKey),
  };
}
