import { Types } from 'mongoose';

import { type Activity, ActivityModel } from '../../mods/activities/db/activity.model.js';
import { type Deal, DealModel } from '../../mods/deals/db/deal.model.js';

// Distinct records per call (titles and subjects carry a counter).
let counter = 0;
const next = () => (counter += 1);

/** Inserts one open deal: LEAD, PHP 250,000.00, on a fresh company id unless given. */
export async function makeDeal(fields: Partial<Deal> = {}) {
  const n = next();
  const title = `Supply contract ${n}`;
  const doc = await DealModel.create({
    title,
    amount: 25_000_000,
    stage: 'LEAD',
    companyId: new Types.ObjectId(),
    contactIds: [],
    ownerId: new Types.ObjectId(),
    expectedCloseOn: '2027-01-29',
    position: n,
    searchTokens: title.toLowerCase().split(/\s+/),
    ...fields,
  });
  return { id: String(doc._id), doc };
}

/** Inserts one logged call linked to a fresh contact id unless links are given. */
export async function makeActivity(fields: Partial<Activity> = {}) {
  const n = next();
  const doc = await ActivityModel.create({
    kind: 'CALL',
    subject: `Follow-up call ${n}`,
    body: '',
    occurredAt: new Date(Date.UTC(2026, 11, 28, 2, n % 60)),
    durationMin: 10,
    direction: 'OUT',
    callOutcome: 'CONNECTED',
    links: { contactIds: [new Types.ObjectId()] },
    ownerId: new Types.ObjectId(),
    ...fields,
  });
  return { id: String(doc._id), doc };
}

/** Inserts one open task due on `dueOn` (default 2026-12-29), assigned to a fresh id. */
export async function makeTask(fields: Partial<Activity> = {}) {
  const n = next();
  return makeActivity({
    kind: 'TASK',
    subject: `Send proposal ${n}`,
    direction: undefined,
    callOutcome: undefined,
    durationMin: undefined,
    dueOn: '2026-12-29',
    assigneeId: new Types.ObjectId(),
    ...fields,
  });
}
