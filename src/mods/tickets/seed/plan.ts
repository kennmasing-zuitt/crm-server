import { addBusinessMinutes } from '../../../shared/time/business.js';
import { addDays, manilaDate, manilaInstant } from '../../../shared/time/manila.js';
import type { TicketRow } from '../dto/ticket.map.js';
import { TICKET_TEXTS } from './texts.js';

const MINUTE = 60_000;
const COMMENTS = ['Mabilis at maayos.', 'Salamat sa tulong!', 'Took two days but solved.', null];

export interface SeedTicket {
  n: number;
  subject: string;
  description: string;
  priority: TicketRow['priority'];
  status: TicketRow['status'];
  createdAt: Date;
  firstRespondedAt: Date | null;
  closedAt: Date | null;
  csat: { score: number; comment?: string; at: Date } | null;
  /** Index into the 3-agent pool; null = unassigned. */
  agent: number | null;
  /** Internal note before the reply. */
  note: boolean;
  version: number;
}

/** 10:15 Manila, `days` calendar days before `now`. */
const daysAgo = (now: Date, days: number, time = '10:15') =>
  manilaInstant(addDays(manilaDate(now), -days), time);

/**
 * The 45 demo tickets (plan C section 7), relative to the seed's `now`: 0-4 breaching (unanswered,
 * created 8+ days ago, past any holiday run), 5-14 closed with CSAT, 15-22 new and on track
 * (minutes old), 23-32 open, 33-38 pending, 39-44 resolved. Every answered ticket met its SLA, so
 * BREACHED shows exactly the five breaching ones at seed time.
 */
export function seedPlan(now: Date): SeedTicket[] {
  return TICKET_TEXTS.map((line, n): SeedTicket => {
    const [subject = '', description = '', priority = 'NORMAL'] = line.split(' | ');
    const base = { n, subject, description, priority: priority as SeedTicket['priority'] };
    const agent = n % 3;
    // Within the SLA, and never later than the seed's own clock.
    const answered = (createdAt: Date) =>
      new Date(
        Math.min(
          addBusinessMinutes(createdAt, 20 + ((n * 17) % 200)).getTime(),
          now.getTime() - 5 * MINUTE,
        ),
      );
    if (n < 5) {
      const createdAt = daysAgo(now, 8 + n, '09:30');
      return {
        ...base,
        status: 'NEW',
        createdAt,
        firstRespondedAt: null,
        closedAt: null,
        csat: null,
        agent,
        note: n % 2 === 0,
        version: 1,
      };
    }
    if (n < 15) {
      const createdAt = daysAgo(now, 40 - n);
      const firstRespondedAt = answered(createdAt);
      const closedAt = new Date(firstRespondedAt.getTime() + 2 * 24 * 60 * MINUTE);
      const comment = COMMENTS[n % COMMENTS.length];
      const csat = {
        score: 1 + ((n * 3) % 5),
        at: new Date(closedAt.getTime() + 90 * MINUTE),
        ...(comment ? { comment } : {}),
      };
      return {
        ...base,
        status: 'CLOSED',
        createdAt,
        firstRespondedAt,
        closedAt,
        csat,
        agent,
        note: n % 3 === 0,
        version: 4,
      };
    }
    if (n < 23) {
      const createdAt = new Date(now.getTime() - (n - 14) * 7 * MINUTE);
      return {
        ...base,
        status: 'NEW',
        createdAt,
        firstRespondedAt: null,
        closedAt: null,
        csat: null,
        agent: n < 17 ? null : agent,
        note: false,
        version: 1,
      };
    }
    const createdAt = daysAgo(now, 2 + (n % 9), '11:00');
    const status = n < 33 ? 'OPEN' : n < 39 ? 'PENDING' : 'RESOLVED';
    return {
      ...base,
      status,
      createdAt,
      firstRespondedAt: answered(createdAt),
      closedAt: null,
      csat: null,
      agent,
      note: n % 4 === 0,
      version: status === 'OPEN' ? 2 : 3,
    };
  }).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
}
