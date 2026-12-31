import type { PortCaller, RequestContext } from '../core/graphql/context.js';
import {
  CUSTOMER_ACTOR,
  type RecordAccess,
  type RecordRef,
  type RecordRefInput,
  type RecordType,
  type TimelineWriter,
} from '../core/ports.js';
import type { RecordProvider, TimelineHook } from '../core/providers.js';
import { timelinePort } from '../mods/timeline/index.js';
import { displayName } from '../shared/person/name.js';

export type RecordProviders = Readonly<Partial<Record<RecordType, RecordProvider>>>;

const keyOf = (ref: RecordRefInput) => `${ref.type}:${ref.id}`;

/** ctx.records over the RecordType -> port registry. A type with no provider is not readable. */
export function recordAccess(caller: PortCaller, providers: RecordProviders): RecordAccess {
  return {
    async canRead(ref) {
      const provider = providers[ref.type];
      return provider ? provider.canRead(caller, ref.id) : false;
    },
    async describe(refs) {
      const byType = new Map<RecordType, string[]>();
      for (const ref of refs) byType.set(ref.type, [...(byType.get(ref.type) ?? []), ref.id]);
      const titles = new Map<string, string>();
      for (const [type, ids] of byType) {
        const provider = providers[type];
        if (!provider) continue;
        for (const row of await provider.describe(caller, [...new Set(ids)])) {
          titles.set(`${type}:${row.id}`, row.title);
        }
      }
      return refs.flatMap((ref): RecordRef[] => {
        const title = titles.get(keyOf(ref));
        return title === undefined ? [] : [{ type: ref.type, id: ref.id, title }];
      });
    },
  };
}

/** ctx.timeline: bound to the signed-in person; without one every write is refused. */
export function timelineFor(
  ctx: Pick<RequestContext, 'principal'>,
  hooks: readonly TimelineHook[],
): TimelineWriter {
  const writer = () => {
    if (!ctx.principal) throw new Error('ctx.timeline needs a signed-in person.');
    const actor = { id: ctx.principal.id, name: displayName(ctx.principal.name) };
    return timelinePort.writerFor(actor, hooks);
  };
  return {
    add: (entry, options) => writer().add(entry, options),
    addMany: (entries, options) => writer().addMany(entries, options),
  };
}

/** ctx.customerTimeline: the system writer for public actions, as CUSTOMER_ACTOR. */
export function customerTimelineFor(hooks: readonly TimelineHook[]): TimelineWriter {
  return timelinePort.writerFor(CUSTOMER_ACTOR, hooks);
}
