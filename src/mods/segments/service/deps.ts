import type { Types } from 'mongoose';

import type { Segment } from '../../../generated/graphql.js';
import { contactsPort, type ContactsPort } from '../../contacts/index.js';
import type { Condition, Rule } from './compile.js';

/** What segments needs from other modules; services take `deps = segmentDeps`, tests pass fakes. */
export interface SegmentDeps {
  contacts: Pick<ContactsPort, 'segmentQuery' | 'companyIdsWhere' | 'describe'>;
  /**
   * Owner names (UserRef). Segments may not import users yet (.dependency-cruiser.cjs ALLOWED;
   * Requests for Staff 3): until the edge exists every owner shows as "Unknown user" by id.
   */
  users: { refsOf: (ids: readonly string[]) => Promise<Array<{ id: string; name: string }>> };
  /**
   * True while a campaign references the segment (SEGMENT_IN_USE). Campaigns may import segments
   * but not the reverse, so campaigns registers this through useSegmentUsage at load. Until it
   * does, every segment counts as in use: deletion fails closed.
   */
  inUse: (segmentId: string) => Promise<boolean>;
  now: () => Date;
}

export const segmentDeps: SegmentDeps = {
  contacts: contactsPort,
  users: { refsOf: async () => [] },
  inUse: async () => true,
  now: () => new Date(),
};

/** Called once by the campaigns module (src/mods/campaigns/index.ts). */
export function useSegmentUsage(check: (segmentId: string) => Promise<boolean>): void {
  segmentDeps.inUse = check;
}

export interface SegmentRow {
  _id: Types.ObjectId;
  name: string;
  rule: Rule;
  ownerId: Types.ObjectId;
  lastCount?: number | null;
  lastEvaluatedAt?: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

const toCondition = (c: Condition) => ({
  field: c.field,
  op: c.op,
  value: c.value ?? null,
  values: c.values?.length ? [...c.values] : null,
  days: c.days ?? null,
});

/** Complete Segment DTOs; the owner as UserRef (a missing account still shows by its id). */
export async function toSegments(
  rows: readonly SegmentRow[],
  deps: Pick<SegmentDeps, 'users'>,
): Promise<Segment[]> {
  const owners = await deps.users.refsOf(rows.map((row) => String(row.ownerId)));
  const byId = new Map(owners.map((o) => [o.id, o]));
  return rows.map((row) => ({
    id: String(row._id),
    name: row.name,
    rule: {
      op: row.rule.op,
      conditions: row.rule.conditions.map(toCondition),
      groups: row.rule.groups.map((g) => ({ op: g.op, conditions: g.conditions.map(toCondition) })),
    },
    owner: byId.get(String(row.ownerId)) ?? { id: String(row.ownerId), name: 'Unknown user' },
    lastCount: row.lastCount ?? null,
    lastEvaluatedAt: row.lastEvaluatedAt ?? null,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}
