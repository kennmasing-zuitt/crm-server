import { describe, expect, it } from 'vitest';

import { makeUser } from '../../../test/factories/users.js';
import { useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs } from '../../../test/session.js';
import { usersPort } from '../index.js';
import { AGENTS, OWNERS } from '../service/admin/tests/docs.js';

const { app } = useTestApp();
type Option = { id: string; name: string; roleKey: string; team: string | null };

describe('account pickers and the users port', () => {
  it('assignableOwners: active sales accounts under the caller scope (ALL vs TEAM)', async () => {
    const ncrRep = await makeUser({ roleKey: 'SALES_REP', fields: { team: 'NCR' } });
    const cebuRep = await makeUser({ roleKey: 'SALES_REP', fields: { team: 'Cebu' } });
    const gone = await makeUser({
      roleKey: 'SALES_REP',
      fields: { team: 'NCR', status: 'DISABLED' },
    });
    const agent = await makeUser({ roleKey: 'SUPPORT_AGENT' });
    const manager = await signedInAs(app(), 'SALES_MANAGER', { fields: { team: 'NCR' } });
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');

    const mine = await gqlAs<{ assignableOwners: Option[] }>(manager, OWNERS);
    const ids = mine.data!.assignableOwners.map((o) => o.id);
    expect(ids.sort()).toEqual([manager.user.id, ncrRep.id].sort());
    const all = await gqlAs<{ assignableOwners: Option[] }>(admin, OWNERS);
    const allIds = all.data!.assignableOwners.map((o) => o.id);
    expect(allIds).toEqual(expect.arrayContaining([manager.user.id, ncrRep.id, cebuRep.id]));
    expect(allIds).not.toContain(gone.id);
    expect(allIds).not.toContain(agent.id);
    expect(all.data!.assignableOwners.find((o) => o.id === cebuRep.id)).toMatchObject({
      roleKey: 'SALES_REP',
      team: 'Cebu',
    });
  });

  it('assignableOwners and supportAgents are refused without their keys', async () => {
    for (const roleKey of ['SALES_REP', 'MARKETING', 'VIEWER', 'SUPPORT_ADMIN'] as const) {
      const caller = await signedInAs(app(), roleKey);
      expect((await gqlAs(caller, OWNERS)).code, roleKey).toBe('FORBIDDEN');
      expect((await gqlAs(caller, AGENTS)).code, roleKey).toBe('FORBIDDEN');
    }
  });

  it('supportAgents: active Support Agents only', async () => {
    const on = await makeUser({ roleKey: 'SUPPORT_AGENT' });
    const off = await makeUser({ roleKey: 'SUPPORT_AGENT', fields: { status: 'DISABLED' } });
    const admin = await signedInAs(app(), 'SUPER_ADMIN');
    const res = await gqlAs<{ supportAgents: Option[] }>(admin, AGENTS);
    const ids = res.data!.supportAgents.map((o) => o.id);
    expect(ids).toContain(on.id);
    expect(ids).not.toContain(off.id);
    expect(res.data!.supportAgents.every((o) => o.roleKey === 'SUPPORT_AGENT')).toBe(true);
  });

  it('port: byId, describe (input order, unknown left out), teamOf, activeByRole', async () => {
    const a = await makeUser({ roleKey: 'SALES_MANAGER', fields: { team: 'Davao' } });
    const b = await makeUser({ roleKey: 'SALES_REP', fields: { team: 'Davao' } });
    await makeUser({ roleKey: 'SALES_REP', fields: { team: 'Davao', status: 'DISABLED' } });
    const viewer = await makeUser({ roleKey: 'VIEWER' });
    expect(await usersPort.byId('nope')).toBeNull();
    expect(await usersPort.byId(b.id)).toMatchObject({ id: b.id, team: 'Davao', status: 'ACTIVE' });
    const unknown = '64d000000000000000000999';
    const described = await usersPort.describe([b.id, unknown, a.id]);
    expect(described.map((u) => u.id)).toEqual([b.id, a.id]);
    expect((await usersPort.teamOf(b.id)).sort()).toEqual([a.id, b.id].sort());
    expect(await usersPort.teamOf(viewer.id)).toEqual([]);
    expect(await usersPort.teamOf(unknown)).toEqual([]);
    const viewers = await usersPort.activeByRole('VIEWER');
    expect(viewers.map((u) => u.id)).toContain(viewer.id);
  });
});
