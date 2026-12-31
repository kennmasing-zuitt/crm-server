import type { PortCaller } from './graphql/context.js';
import type { SearchHit, TimelineEntry, WriteOptions } from './ports.js';

// Registry entry types for src/compose/{records,searchProviders,timelineHooks,sessionHooks}.ts.
// A module implements these in its port; compose wires them. Frozen in slice 0.

/** One module's answer for a RecordType (src/compose/records.ts). */
export interface RecordProvider {
  canRead(ctx: PortCaller, id: string): Promise<boolean>;
  /** Titles of the ids the caller may read; ids out of scope or unknown are left out. */
  describe(ctx: PortCaller, ids: readonly string[]): Promise<Array<{ id: string; title: string }>>;
}

/**
 * Applies its own read key and scope, returns at most `first` (<= 8) hits, [] when the caller
 * lacks the key. `q` is already trimmed, NFC-normalised and 2-60 characters.
 */
export type SearchProvider = (ctx: PortCaller, q: string, first: number) => Promise<SearchHit[]>;

/** Runs after each timeline insert, inside the writer's transaction (lastActivityAt). */
export type TimelineHook = (entry: TimelineEntry, options: WriteOptions) => Promise<void>;

/** Runs when a session ends: sign-out, idle expiry, epoch bump, lock. Must not throw. */
export type SessionHook = (sessionId: string) => void | Promise<void>;
