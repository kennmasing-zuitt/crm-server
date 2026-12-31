import { describe, expect, it } from 'vitest';

import type { ForecastRow } from '../../deals/index.js';
import { modules } from '../../index.js';
import type { RoleKey } from '../../roles/index.js';
import { gqlAs, signedInAs } from '../../../test/session.js';
import { makeCaller } from '../../../test/factories/callers.js';
import { useTestApp } from '../../../test/harness.js';
import { analyticsResolvers, type AnalyticsPorts } from '../resolvers/index.js';
import { forecast } from '../service/forecast.js';

// forecast and trends over HTTP through the real guard, with fake deals/activities/tickets ports
// (those modules belong to other writers): gate, scope width, argument checks and the DTO shape.
const calls: Array<{ scope: string; range: unknown; callerId: string | undefined }> = [];
const rows: ForecastRow[] = [
  {
    id: 'a',
    amount: 1_000_000,
    stage: 'NEGOTIATION',
    expectedCloseOn: '2026-12-20',
    closedOn: null,
  },
  { id: 'b', amount: 333, stage: 'QUALIFIED', expectedCloseOn: '2026-11-03', closedOn: null },
  { id: 'c', amount: 250_000, stage: 'WON', expectedCloseOn: null, closedOn: '2026-10-09' },
];
const ports: AnalyticsPorts = {
  deals: {
    forecastRows: async (ctx, range, scope) => {
      calls.push({ scope, range, callerId: ctx.principal?.id });
      return rows;
    },
    stats: async () => ({ wonRevenue: 250_000, created: 4, won: 1 }),
  },
  activities: { stats: async () => ({ logged: 9 }) },
  tickets: {
    stats: async () => ({ opened: 2, slaDue: 0, slaMet: 0, csatCount: 0, csatSum: 0 }),
  },
};
type Audited = { action: string; outcome: string; reason?: string; meta?: Record<string, unknown> };
const audited: Audited[] = [];
const { app } = useTestApp({
  modules: modules.map((mod) =>
    mod.name === 'analytics' ? { ...mod, resolvers: analyticsResolvers(ports) } : mod,
  ),
  audit: { insert: async (record) => void audited.push(record) },
});

const FORECAST = `query ($period: ForecastPeriod!, $scope: PipelineScope, $on: Date) {
  forecast(period: $period, scope: $scope, on: $on) {
    period scope start end weighted won openTotal
    byStage { stage probability count total weighted }
    byMonth { month weighted won openTotal }
  }
}`;
const TRENDS = `query ($period: TrendPeriod!, $on: Date) {
  trends(period: $period, on: $on) {
    period start end previousStart previousEnd metrics { metric current previous deltaPct }
  }
}`;

const forecastAs = async (role: RoleKey, vars: Record<string, unknown>) =>
  gqlAs(await signedInAs(app(), role), FORECAST, vars);

describe('forecast over HTTP', () => {
  it('computes the quarter for the caller, passing the scope and range to the deals port', async () => {
    const rep = await signedInAs(app(), 'SALES_REP');
    calls.length = 0;
    const res = await gqlAs<{ forecast: Record<string, unknown> }>(rep, FORECAST, {
      period: 'QUARTER',
      on: '2026-11-15',
    });
    expect(res.errors).toEqual([]);
    expect(calls).toEqual([
      { scope: 'MINE', range: { start: '2026-10-01', end: '2026-12-31' }, callerId: rep.user.id },
    ]);
    expect(res.data?.forecast).toMatchObject({
      period: 'QUARTER',
      scope: 'MINE',
      start: '2026-10-01',
      end: '2026-12-31',
      weighted: 750_083,
      won: 250_000,
      openTotal: 1_000_333,
      byMonth: [
        { month: '2026-10', weighted: 0, won: 250_000, openTotal: 0 },
        { month: '2026-11', weighted: 83, won: 0, openTotal: 333 },
        { month: '2026-12', weighted: 750_000, won: 0, openTotal: 1_000_000 },
      ],
    });
    expect((res.data?.forecast.byStage as unknown[])[1]).toEqual({
      stage: 'QUALIFIED',
      probability: 25,
      count: 1,
      total: 333,
      weighted: 83,
    });
  });

  it('defaults on to today in Manila (the period contains today)', async () => {
    const res = await forecastAs('VIEWER', { period: 'MONTH', scope: 'ALL' });
    expect(res.errors).toEqual([]);
    const f = (res.data as { forecast: { start: string; end: string } }).forecast;
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
    expect(f.start <= today && today <= f.end).toBe(true);
  });

  it.each([
    ['SALES_REP', 'MINE', true],
    ['SALES_REP', 'TEAM', false],
    ['SALES_REP', 'ALL', false],
    ['SALES_MANAGER', 'TEAM', true],
    ['SALES_MANAGER', 'ALL', false],
    ['VIEWER', 'ALL', true],
    ['SUPER_ADMIN', 'ALL', true],
  ] as const)('%s asking scope %s -> allowed %s', async (role, scope, allowed) => {
    audited.length = 0;
    const res = await forecastAs(role, { period: 'MONTH', scope, on: '2026-12-01' });
    if (allowed) {
      expect(res.errors).toEqual([]);
      expect((res.data as { forecast: { scope: string } }).forecast.scope).toBe(scope);
      return;
    }
    expect(res.code).toBe('FORBIDDEN');
    expect(audited.map((a) => [a.action, a.outcome, a.reason, a.meta?.key])).toEqual([
      ['security.denied-scope', 'DENIED', 'SCOPE', 'forecast:read'],
    ]);
  });

  it.each(['MARKETING', 'SUPPORT_AGENT'] as const)('%s holds no forecast:read', async (role) => {
    const res = await forecastAs(role, { period: 'MONTH' });
    expect(res.code).toBe('FORBIDDEN');
  });

  it('an impossible date is refused by the Date scalar before the resolver runs', async () => {
    calls.length = 0;
    for (const on of ['2026-13-01', '2027-02-29']) {
      const res = await forecastAs('VIEWER', { period: 'MONTH', on });
      expect(res.code, on).toBe('BAD_USER_INPUT');
    }
    expect(calls).toEqual([]);
  });

  it('the service itself refuses an impossible date (called without the scalar)', async () => {
    const { caller } = makeCaller(['forecast:read']);
    await expect(
      forecast(caller, { period: 'MONTH', on: '2027-02-29' }, ports.deals),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      extra: { fields: [expect.objectContaining({ path: 'on' })] },
    });
  });
});

describe('trends over HTTP', () => {
  it('returns every metric for the week, previous week and deltas', async () => {
    const res = await gqlAs<{ trends: Record<string, unknown> }>(
      await signedInAs(app(), 'MARKETING'),
      TRENDS,
      { period: 'WEEK', on: '2026-12-31' },
    );
    expect(res.errors).toEqual([]);
    expect(res.data?.trends).toMatchObject({
      period: 'WEEK',
      start: '2026-12-28',
      end: '2027-01-03',
      previousStart: '2026-12-21',
      previousEnd: '2026-12-27',
    });
    const metrics = res.data?.trends.metrics as Array<Record<string, unknown>>;
    expect(metrics).toHaveLength(7);
    expect(metrics[0]).toEqual({
      metric: 'WON_REVENUE',
      current: 250_000,
      previous: 250_000,
      deltaPct: 0,
    });
    expect(metrics[5]).toEqual({
      metric: 'SLA_MET_RATE',
      current: null,
      previous: null,
      deltaPct: null,
    });
  });

  it('SALES_REP holds no analytics:read', async () => {
    const res = await gqlAs(await signedInAs(app(), 'SALES_REP'), TRENDS, { period: 'MONTH' });
    expect(res.code).toBe('FORBIDDEN');
  });
});
