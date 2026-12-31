import type { RecordRef } from '../../../core/ports.js';
import { isBusinessDay } from '../../../shared/time/business.js';
import { addDays, manilaDate, manilaInstant } from '../../../shared/time/manila.js';
import { seedId } from '../../../shared/seed/seedId.js';
import type { ActivityKind } from '../db/activity.model.js';
import type { OwnerLocal, SeedLinks } from './links.js';
import { BODIES, CALL_OUTCOMES, KIND_RHYTHM, pick, SUBJECTS } from './templates.js';

export const SEED_ACTIVITY_COUNT = 300;
const MINUTE = 60_000;

export interface SeedRow {
  n: number;
  kind: ActivityKind;
  subject: string;
  body: string;
  occurredAt: Date;
  durationMin?: number;
  direction?: 'IN' | 'OUT';
  callOutcome?: (typeof CALL_OUTCOMES)[number];
  dueOn?: string;
  /** Done tasks only: completion instant. */
  doneAt?: Date;
  owner: OwnerLocal;
  links: { contactIds: string[]; companyId?: string; dealId?: string };
  refs: RecordRef[];
}

const ref = (type: RecordRef['type'], key: string, title: string): RecordRef => ({
  type,
  id: String(seedId(key)),
  title,
});

/** Business days (Mon-Fri, not a PH holiday) from `days` calendar days ago up to yesterday. */
function businessDaysBack(today: string, days: number): string[] {
  const out: string[] = [];
  for (let d = days; d >= 1; d -= 1)
    if (isBusinessDay(addDays(today, -d))) out.push(addDays(today, -d));
  return out;
}

/** Which record a row is about: contacts 6 in 10, deals 3 in 10, companies 1 in 10. */
function target(i: number, links: SeedLinks, now: Date, today: string, days: string[]) {
  const mode = i % 10;
  const slot = `${String(9 + Math.floor(((i * 5) % 16) / 2)).padStart(2, '0')}:${(i * 5) % 2 ? '30' : '00'}`;
  if (mode <= 5) {
    // The shift per lap of 120 rows gives each contact a mix of kinds (the rhythm divides 120).
    const c = links.contacts[(i * 37 + Math.floor(i / 120) * 11) % links.contacts.length]!;
    const company = c.companyN ? links.companies[c.companyN - 1] : undefined;
    const refs = [ref('CONTACT', `contacts:${c.n}`, c.name)];
    if (company) refs.push(ref('COMPANY', `companies:${company.n}`, company.name));
    return { owner: c.owner, refs, at: manilaInstant(pick(days, i * 7), slot) };
  }
  if (mode === 9) {
    const co = links.companies[(i * 7) % links.companies.length]!;
    return {
      owner: co.owner,
      refs: [ref('COMPANY', `companies:${co.n}`, co.name)],
      at: manilaInstant(pick(days, i * 3), slot),
    };
  }
  // A deal touch lands between the deal's creation and its lastActivityAt, so the seeded stale
  // and closed deals keep the dates s-pipeline gave them (the hook never moves backwards).
  const d = links.deals[(i * 13) % links.deals.length]!;
  const span: number[] = [];
  for (let a = d.touchDaysAgo; a <= d.createdDaysAgo; a += 1) {
    if (isBusinessDay(addDays(today, -a))) span.push(a);
  }
  const ago = span.length ? pick(span, i * 3) : d.touchDaysAgo;
  const time = ago === d.touchDaysAgo || ago === d.createdDaysAgo ? '09:00' : slot;
  const refs = [
    ref('DEAL', `deals:${d.n}`, d.title),
    ...d.contactNs.map((k) => ref('CONTACT', `contacts:${k}`, links.contacts[k - 1]!.name)),
    ref('COMPANY', `companies:${d.companyN}`, links.companies[d.companyN - 1]!.name),
  ];
  const at = manilaInstant(addDays(today, -ago), time);
  const last = manilaInstant(addDays(today, -d.touchDaysAgo), d.touchTime);
  return {
    owner: d.owner,
    refs,
    at: new Date(Math.min(at.getTime(), now.getTime() - MINUTE)),
    notAfter: last,
  };
}

/**
 * The 300 seeded activities, a pure function of the seed run's `now`: touches on Manila business
 * days over the last 90 days, and 45 tasks (15 done, 12 overdue, 6 due today, 12 upcoming).
 */
export function seedPlan(links: SeedLinks, now: Date): SeedRow[] {
  const today = manilaDate(now);
  const days = businessDaysBack(today, 90);
  let task = 0;
  const seen: Record<string, number> = {};
  return Array.from({ length: SEED_ACTIVITY_COUNT }, (_, i): SeedRow => {
    const kind = pick(KIND_RHYTHM, i);
    const t = target(i, links, now, today, days);
    const k = (seen[kind] = (seen[kind] ?? -1) + 1);
    const row: SeedRow = {
      n: i + 1,
      kind,
      subject: pick(SUBJECTS[kind], k + Math.floor(i / 120) * 2),
      body: pick(BODIES[kind], k * 3 + 1),
      occurredAt: t.at,
      owner: t.owner,
      links: {
        contactIds: t.refs.filter((r) => r.type === 'CONTACT').map((r) => r.id),
        companyId: t.refs.find((r) => r.type === 'COMPANY')?.id,
        dealId: t.refs.find((r) => r.type === 'DEAL')?.id,
      },
      refs: t.refs,
    };
    if (kind === 'CALL') {
      row.callOutcome = pick(CALL_OUTCOMES, i);
      row.direction = i % 4 === 3 ? 'IN' : 'OUT';
      row.durationMin = row.callOutcome === 'CONNECTED' ? 4 + ((i * 7) % 31) : 1;
    } else if (kind === 'EMAIL') {
      row.direction = i % 3 === 1 ? 'IN' : 'OUT';
    } else if (kind === 'MEETING') {
      row.durationMin = pick([30, 45, 60, 90], i);
    } else if (kind === 'TASK') {
      Object.assign(row, taskTiming(task, row.occurredAt, today, now));
      task += 1;
      // A task on a deal is created no later than the deal's last touch, so no deal gets an
      // activity after it: the 12 stale deals keep no activity in the last 7 days.
      if (t.notAfter && row.occurredAt > t.notAfter) row.occurredAt = t.notAfter;
    }
    return row;
  });
}

/** Done tasks keep their touch day; open ones are due around today (Manila). */
function taskTiming(t: number, touchAt: Date, today: string, now: Date) {
  const phase = t % 15;
  if (phase < 5) {
    return {
      dueOn: manilaDate(touchAt),
      doneAt: new Date(Math.min(touchAt.getTime() + 30 * MINUTE, now.getTime() - MINUTE)),
      occurredAt: new Date(touchAt.getTime() - 30 * MINUTE),
    };
  }
  const dueOn =
    phase < 9 ? addDays(today, -(1 + (t % 7))) : phase < 11 ? today : addDays(today, 1 + (t % 14));
  const created = manilaInstant(addDays(dueOn < today ? dueOn : today, -3), '10:00');
  return { dueOn, occurredAt: new Date(Math.min(created.getTime(), now.getTime() - MINUTE)) };
}
