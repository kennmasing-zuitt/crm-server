import type { Express } from 'express';
import { Types } from 'mongoose';

import type { PortCaller, RecordProvider } from '../../../core/module.js';
import { type AppOptions } from '../../../app.js';
import type { RoleKey } from '../../roles/index.js';
import { ownerInScope } from '../../../shared/authz/scope.js';
import { gqlAs, type SignedIn, signedInAs } from '../../../test/session.js';
import { dealsPort } from '../index.js';

/**
 * Companies and contacts are s-people's modules (stubs on this branch). These stand-ins answer
 * canRead / describe the way their ports promise: the record exists and its owner is inside the
 * caller's companies:read / contacts:read scope.
 */
export class FakeRecords {
  private readonly rows = new Map<string, { title: string; ownerId: string }>();
  constructor(private readonly key: 'companies:read' | 'contacts:read') {}

  add(title: string, ownerId: string): string {
    const id = new Types.ObjectId().toString();
    this.rows.set(id, { title, ownerId });
    return id;
  }

  provider(): RecordProvider {
    const visible = async (ctx: PortCaller, id: string) => {
      const row = this.rows.get(id);
      return !!row && (await ownerInScope(ctx, this.key, row.ownerId));
    };
    return {
      canRead: visible,
      describe: async (ctx, ids) => {
        const out: Array<{ id: string; title: string }> = [];
        for (const id of ids)
          if (await visible(ctx, id)) out.push({ id, title: this.rows.get(id)!.title });
        return out;
      },
    };
  }
}

export const companies = new FakeRecords('companies:read');
export const contacts = new FakeRecords('contacts:read');

/** App options: the real deals port plus the stand-ins above. */
export const appOptions = (): AppOptions => ({
  records: { DEAL: dealsPort, COMPANY: companies.provider(), CONTACT: contacts.provider() },
});

export const DEAL_FIELDS = `
  id title amount stage probability weighted companyId company { type id title }
  contactIds contacts { type id title } owner { id name } expectedCloseOn closedAt
  lostReason lostNote followUpOn followUpNote followUpDue stale nextActivity { state at }
  lastActivityAt stageChangedAt position version createdAt updatedAt`;

export interface DealOut {
  id: string;
  title: string;
  amount: number;
  stage: string;
  probability: number;
  weighted: number;
  companyId: string;
  company: { type: string; id: string; title: string } | null;
  contactIds: string[];
  contacts: Array<{ id: string; title: string }>;
  owner: { id: string; name: string };
  expectedCloseOn: string | null;
  closedAt: string | null;
  lostReason: string | null;
  lostNote: string | null;
  followUpOn: string | null;
  followUpNote: string | null;
  followUpDue: boolean;
  stale: boolean;
  nextActivity: { state: string; at: string | null };
  position: number;
  version: number;
}

export const CREATE = `mutation ($input: CreateDealInput!) { createDeal(input: $input) { ${DEAL_FIELDS} } }`;
export const MOVE = `mutation ($id: ID!, $stage: DealStage!, $beforeId: ID, $v: Int!,
  $lostReason: LostReason, $lostNote: String, $closedOn: Date) {
  moveDeal(id: $id, stage: $stage, beforeId: $beforeId, expectedVersion: $v,
    lostReason: $lostReason, lostNote: $lostNote, closedOn: $closedOn) { ${DEAL_FIELDS} } }`;
export const DEAL = `query ($id: ID!) { deal(id: $id) { ${DEAL_FIELDS} } }`;
export const TIMELINE = `query ($id: ID!) { timeline(ref: { type: DEAL, id: $id }) {
  items { kind summary refs { type id title } meta { key value } } } }`;

let n = 0;

/** A signed-in sales account (team NCR unless given) with one company and contact it owns. */
export async function salesPerson(app: Express, roleKey: RoleKey, team = 'NCR') {
  n += 1;
  const who = await signedInAs(app, roleKey, { fields: team ? { team } : {} });
  const companyId = companies.add(`Kumpanya ${n} Inc.`, who.user.id);
  const contactId = contacts.add(`Juan Dela Cruz ${n}`, who.user.id);
  return { ...who, companyId, contactId };
}

/** createDeal as `who` on their own company; returns the deal or throws with the error code. */
export async function createAs(
  who: SignedIn & { companyId: string },
  input: Record<string, unknown> = {},
): Promise<DealOut> {
  n += 1;
  const res = await gqlAs<{ createDeal: DealOut }>(who, CREATE, {
    input: { title: `Supply deal ${n}`, amount: 25_000_000, companyId: who.companyId, ...input },
  });
  if (!res.data?.createDeal) throw new Error(`createDeal: ${res.code} ${res.errors[0]?.message}`);
  return res.data.createDeal;
}
