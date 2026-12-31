import type { Express } from 'express';

import type { RoleKey } from '../mods/roles/index.js';
import { type MadeUser, makeSession, makeUser, type UserOptions } from './factories/users.js';
import { type GqlResult, newClient, type TestClient } from './harness.js';

export interface SignedIn {
  user: MadeUser;
  sessionId: string;
  client: TestClient;
}

/**
 * Inserts a user of the role with a FULL session and returns a client that carries its cookie.
 * No password or code is exchanged: use the real sign-in mutations to test those.
 */
export async function signedInAs(
  app: Express,
  roleKey: RoleKey,
  options: Omit<UserOptions, 'roleKey'> = {},
): Promise<SignedIn> {
  const user = await makeUser({ ...options, roleKey });
  const session = await makeSession(user.id);
  const client = newClient(app);
  client.cookie = session.token;
  return { user, sessionId: session.id, client };
}

/** Runs one operation as a signed-in session. */
export function gqlAs<T = Record<string, unknown>>(
  session: Pick<SignedIn, 'client'>,
  doc: string,
  vars?: Record<string, unknown>,
): Promise<GqlResult<T>> {
  return session.client.gql<T>(doc, vars);
}
