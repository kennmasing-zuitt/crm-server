import { beforeAll, describe, expect, it } from 'vitest';

import { useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs } from '../../../test/session.js';
import { appOptions, createAs, DEAL, type DealOut, salesPerson } from './helpers.js';

// Scope A / T / O over HTTP (plan C section 4): Sales Rep = own deals, Sales Manager = deals of
// owners on their team, admins / Viewer / Support Admin = all. One deal outside the caller's scope
// is NOT_FOUND, never FORBIDDEN (graft 8); a board scope wider than the caller's is FORBIDDEN.
const { app } = useTestApp(appOptions());

type People = Awaited<ReturnType<typeof salesPerson>>;
let rep: People, rep2: People, cebu: People, manager: People;
const deals: Record<string, DealOut> = {};

const PIPELINE = `query ($scope: PipelineScope) { pipeline(scope: $scope) {
  scope columns { stage count deals { id } } } }`;
const LIST = `query { deals(first: 50) { total items { id } } }`;

const idsOf = (data: { pipeline: { columns: Array<{ deals: Array<{ id: string }> }> } }) =>
  data.pipeline.columns.flatMap((c) => c.deals.map((d) => d.id)).sort();

beforeAll(async () => {
  rep = await salesPerson(app(), 'SALES_REP');
  rep2 = await salesPerson(app(), 'SALES_REP');
  cebu = await salesPerson(app(), 'SALES_REP', 'Cebu');
  manager = await salesPerson(app(), 'SALES_MANAGER');
  deals.rep = await createAs(rep);
  deals.rep2 = await createAs(rep2);
  deals.cebu = await createAs(cebu);
  deals.manager = await createAs(manager);
});

describe('deals scope: own / team / all', () => {
  it('a Sales Rep reads their own deal and gets NOT_FOUND for a teammate or another team', async () => {
    expect((await gqlAs(rep, DEAL, { id: deals.rep!.id })).code).toBeNull();
    const teammate = await gqlAs(rep, DEAL, { id: deals.rep2!.id });
    expect(teammate.code).toBe('NOT_FOUND');
    expect(teammate.data).toBeNull();
    expect((await gqlAs(rep, DEAL, { id: deals.cebu!.id })).code).toBe('NOT_FOUND');
  });

  it('a Sales Manager reads every deal of the NCR team and none of Cebu', async () => {
    for (const key of ['rep', 'rep2', 'manager']) {
      expect((await gqlAs(manager, DEAL, { id: deals[key]!.id })).code, key).toBeNull();
    }
    expect((await gqlAs(manager, DEAL, { id: deals.cebu!.id })).code).toBe('NOT_FOUND');
  });

  it('admins, Support Admin and Viewer read every deal', async () => {
    for (const roleKey of ['REGULAR_ADMIN', 'SUPER_ADMIN', 'SUPPORT_ADMIN', 'VIEWER'] as const) {
      const who = await signedInAs(app(), roleKey);
      for (const key of Object.keys(deals)) {
        expect(
          (await gqlAs(who, DEAL, { id: deals[key]!.id })).code,
          `${roleKey} ${key}`,
        ).toBeNull();
      }
    }
  });

  it('roles without deals:read are FORBIDDEN on every deals query', async () => {
    for (const roleKey of ['MARKETING', 'SUPPORT_AGENT'] as const) {
      const who = await signedInAs(app(), roleKey);
      expect((await gqlAs(who, DEAL, { id: deals.rep!.id })).code, roleKey).toBe('FORBIDDEN');
      expect((await gqlAs(who, PIPELINE, {})).code, roleKey).toBe('FORBIDDEN');
      expect((await gqlAs(who, LIST)).code, roleKey).toBe('FORBIDDEN');
    }
  });

  it('deals(filter) lists only deals in scope, with a matching total', async () => {
    const mine = await gqlAs<{ deals: { total: number; items: { id: string }[] } }>(rep, LIST);
    expect(mine.data!.deals.items.map((d) => d.id)).toEqual([deals.rep!.id]);
    expect(mine.data!.deals.total).toBe(1);
    const team = await gqlAs<{ deals: { total: number; items: { id: string }[] } }>(manager, LIST);
    expect(team.data!.deals.items.map((d) => d.id).sort()).toEqual(
      [deals.rep!.id, deals.rep2!.id, deals.manager!.id].sort(),
    );
    expect(team.data!.deals.total).toBe(3);
  });

  it('a Sales Rep may ask the board for MINE only; TEAM and ALL are FORBIDDEN', async () => {
    const mine = await gqlAs<Parameters<typeof idsOf>[0]>(rep, PIPELINE, { scope: 'MINE' });
    expect(idsOf(mine.data!)).toEqual([deals.rep!.id]);
    expect((await gqlAs(rep, PIPELINE, { scope: 'TEAM' })).code).toBe('FORBIDDEN');
    expect((await gqlAs(rep, PIPELINE, { scope: 'ALL' })).code).toBe('FORBIDDEN');
  });

  it('a Sales Manager sees MINE and TEAM; ALL is FORBIDDEN', async () => {
    const mine = await gqlAs<Parameters<typeof idsOf>[0]>(manager, PIPELINE, { scope: 'MINE' });
    expect(idsOf(mine.data!)).toEqual([deals.manager!.id]);
    const team = await gqlAs<Parameters<typeof idsOf>[0]>(manager, PIPELINE, { scope: 'TEAM' });
    expect(idsOf(team.data!)).toEqual([deals.rep!.id, deals.rep2!.id, deals.manager!.id].sort());
    expect((await gqlAs(manager, PIPELINE, { scope: 'ALL' })).code).toBe('FORBIDDEN');
  });

  it('a Viewer may ask ALL and sees every deal; MINE is empty for a non-owner', async () => {
    const viewer = await signedInAs(app(), 'VIEWER');
    const all = await gqlAs<Parameters<typeof idsOf>[0]>(viewer, PIPELINE, { scope: 'ALL' });
    expect(idsOf(all.data!)).toEqual(
      Object.values(deals)
        .map((d) => d.id)
        .sort(),
    );
    const mine = await gqlAs<Parameters<typeof idsOf>[0]>(viewer, PIPELINE, {});
    expect(idsOf(mine.data!)).toEqual([]);
  });

  it('a malformed id is VALIDATION_ERROR naming the field', async () => {
    const res = await gqlAs(rep, DEAL, { id: 'not-an-id' });
    expect(res.code).toBe('VALIDATION_ERROR');
    expect(res.errors[0]?.extensions.fields).toEqual([
      expect.objectContaining({ path: 'id', rule: 'invalid' }),
    ]);
  });
});
