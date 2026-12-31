import type {
  RecordRefInput,
  SystemActor,
  TimelineActor,
  TimelineEntry,
  TimelineWriter,
} from '../../core/ports.js';
import type { TimelineHook } from '../../core/providers.js';

export type { TimelineKind } from './kinds.js';

/**
 * Timeline port (plan C section 1). No feature module imports timeline: modules write through
 * ctx.timeline (built by src/compose/context.ts from writerFor) and read through the
 * timeline(ref) query. Frozen in slice 0.
 */
export interface TimelinePort {
  /**
   * The writer bound to one actor (an account, or a SystemActor for a public action); hooks run
   * after every insert inside the same transaction.
   */
  writerFor(actor: TimelineActor | SystemActor, hooks: readonly TimelineHook[]): TimelineWriter;
  /** The newest entry on the record, or null when it has none (or the id is malformed). */
  latestFor(ref: RecordRefInput): Promise<TimelineEntry | null>;
}
