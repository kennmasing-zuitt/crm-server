import type { AiProvider } from '../../../generated/graphql.js';
import { peekKey } from './keyStore.js';

export interface AiStatusDto {
  available: boolean;
  provider: AiProvider | null;
  model: string | null;
}

export const NO_KEY: AiStatusDto = { available: false, provider: null, model: null };

/** Status only: whether a key is held for the session, its provider and model. Never the key. */
export function statusOf(sessionId: string | undefined): AiStatusDto {
  const entry = sessionId ? peekKey(sessionId) : undefined;
  return entry ? { available: true, provider: entry.provider, model: entry.model } : NO_KEY;
}
