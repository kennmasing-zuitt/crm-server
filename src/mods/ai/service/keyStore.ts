import type { AiProvider } from '../../../generated/graphql.js';
import type { SecretKey } from './secretKey.js';

/**
 * The visitor's AI key per session, in this process's memory only (DECISIONS row 4, plan C
 * section 6). Never persisted, logged or returned. An entry ends on forget(sessionId) (sign-out,
 * idle or absolute expiry, epoch bump, lock: the session hooks), on a key the provider rejects,
 * and by itself: IDLE_MS after its last use or MAX_AGE_MS after it was set, whichever is first,
 * so a visitor who walks away does not leave a key behind. The sweep runs every SWEEP_MS.
 */
export const IDLE_MS = 480 * 60_000; // the longest idle sign-out Security settings allow
export const MAX_AGE_MS = 12 * 60 * 60_000; // the absolute session lifetime
export const SWEEP_MS = 5 * 60_000;

export interface KeyEntry {
  provider: AiProvider;
  model: string;
  key: SecretKey;
  setAt: number;
  usedAt: number;
}

const entries = new Map<string, KeyEntry>();
let sweeper: NodeJS.Timeout | undefined;

const expired = (entry: KeyEntry, now: number) =>
  now - entry.usedAt >= IDLE_MS || now - entry.setAt >= MAX_AGE_MS;

/** Drops every expired entry. Returns how many were dropped. */
export function sweep(now = Date.now()): number {
  let dropped = 0;
  for (const [sessionId, entry] of entries) {
    if (expired(entry, now)) {
      entries.delete(sessionId);
      dropped += 1;
    }
  }
  return dropped;
}

function startSweeper(): void {
  if (sweeper) return;
  sweeper = setInterval(() => sweep(), SWEEP_MS);
  // Never keeps the process alive on its own.
  sweeper.unref();
}

export function setKey(
  sessionId: string,
  value: Pick<KeyEntry, 'provider' | 'model' | 'key'>,
  now = Date.now(),
): void {
  entries.set(sessionId, { ...value, setAt: now, usedAt: now });
  startSweeper();
}

/** The live entry for the session, or undefined. Reading the status does not count as use. */
export function peekKey(sessionId: string, now = Date.now()): KeyEntry | undefined {
  const entry = entries.get(sessionId);
  if (entry && expired(entry, now)) {
    entries.delete(sessionId);
    return undefined;
  }
  return entry;
}

/** The live entry for the session, marked used (a draft or summary), or undefined. */
export function useKey(sessionId: string, now = Date.now()): KeyEntry | undefined {
  const entry = peekKey(sessionId, now);
  if (entry) entry.usedAt = now;
  return entry;
}

/** Session hook: never throws; an unknown id is a no-op. */
export function forget(sessionId: string): void {
  entries.delete(sessionId);
}

/** Test and ops view: how many keys are held right now. Never the keys. */
export const heldCount = () => entries.size;
