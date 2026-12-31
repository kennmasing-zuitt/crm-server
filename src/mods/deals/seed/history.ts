import type { ClientSession } from 'mongoose';

import type { PortCaller, RecordAccess, TimelineWriter } from '../../../core/module.js';
import { companiesPort } from '../../companies/index.js';
import { contactsPort } from '../../contacts/index.js';
import type { UserSummary } from '../../users/index.js';
import { formatPesos } from '../../../shared/money.js';
import type { DealRow } from '../dto/deal.map.js';
import { LOST_REASON_LABEL, STAGE_LABEL } from '../service/history.js';
import { timelineRefs } from '../service/links.js';
import type { SeedDeal } from './resolve.js';

/**
 * Titles for seeded timeline refs, read through the companies and contacts ports as the deal's
 * owner with read scope ALL (the seed is a trusted batch, not a request). A port that is not
 * filled in yet answers [] and the refs keep their plain type word.
 */
export function seedRecords(owner: UserSummary): Pick<PortCaller, 'records'> {
  const caller: PortCaller = {
    requestId: 'seed',
    principal: {
      id: owner.id,
      email: owner.email,
      roleKey: owner.roleKey,
      name: { given: owner.name, family: '' },
      team: owner.team,
      lastSignInAt: null,
    },
    permissions: new Set(['contacts:read', 'companies:read']),
    scopes: new Map([
      ['contacts:read', 'ALL'],
      ['companies:read', 'ALL'],
    ]),
    teamMemberIds: async () => [owner.id],
    audit: async () => {},
    records: null as unknown as RecordAccess,
  };
  const records: RecordAccess = {
    canRead: async () => true,
    async describe(refs) {
      const ids = (type: string) => refs.filter((r) => r.type === type).map((r) => r.id);
      const [companies, contacts] = await Promise.all([
        companiesPort.describe(caller, ids('COMPANY')),
        contactsPort.describe(caller, ids('CONTACT')),
      ]);
      return [
        ...companies.map((c) => ({ type: 'COMPANY' as const, ...c })),
        ...contacts.map((c) => ({ type: 'CONTACT' as const, ...c })),
      ];
    },
  };
  caller.records = records;
  return { records };
}

/**
 * Seeded history of one new deal, through the real timeline service: created (in Lead), then the
 * move to its stage (or the win / loss), then the follow-up when it has one.
 */
export async function seedHistory(
  writer: TimelineWriter,
  records: Pick<PortCaller, 'records'>,
  deal: SeedDeal,
  session: ClientSession,
): Promise<void> {
  const row = deal.doc as unknown as DealRow;
  const { subject, refs } = await timelineRefs(records, row);
  const add = (kind: string, at: Date, summary: string, meta: Record<string, string | null>) =>
    writer.add({ kind, subject, refs, summary, meta, at }, { session });
  const pesos = formatPesos(row.amount);
  await add('DEAL_CREATED', row.createdAt, `Created in Lead at ${pesos}`, { stage: 'LEAD' });
  if (row.stage === 'WON') {
    await add('DEAL_WON', row.closedAt!, `Won at ${pesos} (was Negotiation)`, {
      from: 'NEGOTIATION',
    });
  } else if (row.stage === 'LOST') {
    const meta = { from: 'PROPOSAL', lostReason: row.lostReason ?? null };
    const reason = LOST_REASON_LABEL[row.lostReason ?? ''] ?? 'Other';
    await add('DEAL_LOST', row.closedAt!, `Lost: ${reason} (was Proposal)`, meta);
  } else if (row.stage !== 'LEAD') {
    const summary = `Moved from Lead to ${STAGE_LABEL[row.stage]}`;
    await add('DEAL_STAGE_CHANGED', row.stageChangedAt, summary, { from: 'LEAD', to: row.stage });
  }
  if (row.followUpOn) {
    const summary = `Follow-up set for ${row.followUpOn}`;
    await add('DEAL_FOLLOW_UP_SET', row.stageChangedAt, summary, { followUpOn: row.followUpOn });
  }
}
