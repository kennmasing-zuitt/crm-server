import { beforeAll, describe, expect, it } from 'vitest';

import { useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs } from '../../../test/session.js';
import { addDays, manilaDate } from '../../../shared/time/manila.js';
import { UserModel } from '../../users/db/user.model.js';
import { DealModel } from '../db/deal.model.js';
import {
  appOptions,
  createAs,
  DEAL_FIELDS,
  type DealOut,
  MOVE,
  salesPerson,
  TIMELINE,
} from './helpers.js';

const { app } = useTestApp(appOptions());

type People = Awaited<ReturnType<typeof salesPerson>>;
let rep: People, rep2: People, manager: People, cebu: People;
type Entries = {
  timeline: {
    items: Array<{ kind: string; summary: string; meta: Array<{ key: string; value: string }> }>;
  };
};

const SET = `mutation ($id: ID!, $on: Date!, $note: String) {
  setFollowUp(id: $id, on: $on, note: $note) { ${DEAL_FIELDS} } }`;
const CLEAR = `mutation ($id: ID!) { clearFollowUp(id: $id) { ${DEAL_FIELDS} } }`;
const REASSIGN = `mutation ($id: ID!, $ownerId: ID!) { reassignDeal(id: $id, ownerId: $ownerId) { ${DEAL_FIELDS} } }`;
const OWNERS = `query { assignableOwners { id } }`;

beforeAll(async () => {
  rep = await salesPerson(app(), 'SALES_REP');
  rep2 = await salesPerson(app(), 'SALES_REP');
  manager = await salesPerson(app(), 'SALES_MANAGER');
  cebu = await salesPerson(app(), 'SALES_REP', 'Cebu');
});

describe('follow-ups', () => {
  it('sets a follow-up for today: due, next activity TODAY, DEAL_FOLLOW_UP_SET; clearing removes it', async () => {
    const deal = await createAs(rep);
    const today = manilaDate(new Date());
    const set = await gqlAs<{ setFollowUp: DealOut }>(rep, SET, {
      id: deal.id,
      on: today,
      note: 'Tawagan ulit',
    });
    expect(set.data!.setFollowUp).toMatchObject({
      followUpOn: today,
      followUpNote: 'Tawagan ulit',
      followUpDue: true,
      nextActivity: { state: 'TODAY', at: today },
      version: 2,
    });
    const later = addDays(today, 5);
    const moved = await gqlAs<{ setFollowUp: DealOut }>(rep, SET, { id: deal.id, on: later });
    expect(moved.data!.setFollowUp).toMatchObject({
      followUpOn: later,
      followUpNote: null,
      followUpDue: false,
      nextActivity: { state: 'FUTURE', at: later },
    });
    const cleared = await gqlAs<{ clearFollowUp: DealOut }>(rep, CLEAR, { id: deal.id });
    expect(cleared.data!.clearFollowUp).toMatchObject({
      followUpOn: null,
      followUpDue: false,
      nextActivity: { state: 'NONE', at: null },
      version: 4,
    });
    const again = await gqlAs<{ clearFollowUp: DealOut }>(rep, CLEAR, { id: deal.id });
    expect(again.data!.clearFollowUp.version).toBe(4);
    const tl = await gqlAs<Entries>(rep, TIMELINE, { id: deal.id });
    expect(tl.data!.timeline.items.map((i) => i.kind)).toEqual([
      'DEAL_FOLLOW_UP_CLEARED',
      'DEAL_FOLLOW_UP_SET',
      'DEAL_FOLLOW_UP_SET',
      'DEAL_CREATED',
    ]);
    expect(tl.data!.timeline.items[1]!.meta).toEqual([{ key: 'followUpOn', value: later }]);
  });

  it('refuses a past date, a closed deal and a note over 200 characters, naming the field', async () => {
    const deal = await createAs(rep);
    const yesterday = addDays(manilaDate(new Date()), -1);
    const past = await gqlAs(rep, SET, { id: deal.id, on: yesterday });
    expect(past.errors[0]?.extensions.fields).toEqual([
      expect.objectContaining({ path: 'on', message: 'Use today or a later date.' }),
    ]);
    const long = await gqlAs(rep, SET, {
      id: deal.id,
      on: addDays(yesterday, 2),
      note: 'x'.repeat(201),
    });
    expect(long.errors[0]?.extensions.fields).toEqual([
      expect.objectContaining({ path: 'note', rule: 'too_long' }),
    ]);
    await gqlAs(rep, MOVE, { id: deal.id, v: 1, stage: 'WON' });
    const closed = await gqlAs(rep, SET, { id: deal.id, on: addDays(yesterday, 2) });
    expect(closed.errors[0]?.extensions.fields).toEqual([
      expect.objectContaining({ path: 'on', message: 'A closed deal takes no follow-up.' }),
    ]);
  });

  it("another rep's deal is NOT_FOUND for both mutations", async () => {
    const theirs = await createAs(rep2);
    expect((await gqlAs(rep, SET, { id: theirs.id, on: manilaDate(new Date()) })).code).toBe(
      'NOT_FOUND',
    );
    expect((await gqlAs(rep, CLEAR, { id: theirs.id })).code).toBe('NOT_FOUND');
  });
});

describe('reassignDeal', () => {
  it('a Sales Manager moves a team deal to a teammate, with DEAL_REASSIGNED', async () => {
    const deal = await createAs(rep);
    const res = await gqlAs<{ reassignDeal: DealOut }>(manager, REASSIGN, {
      id: deal.id,
      ownerId: rep2.user.id,
    });
    expect(res.data!.reassignDeal).toMatchObject({
      owner: { id: rep2.user.id, name: 'Carmela Villanueva' },
      version: 2,
    });
    const tl = await gqlAs<Entries>(manager, TIMELINE, { id: deal.id });
    expect(tl.data!.timeline.items[0]).toMatchObject({
      kind: 'DEAL_REASSIGNED',
      meta: [
        { key: 'fromOwnerId', value: rep.user.id },
        { key: 'toOwnerId', value: rep2.user.id },
      ],
    });
    // The old owner no longer sees it; the new one does.
    expect(
      (await gqlAs(rep, `query ($id: ID!) { deal(id: $id) { id } }`, { id: deal.id })).code,
    ).toBe('NOT_FOUND');
    const same = await gqlAs<{ reassignDeal: DealOut }>(manager, REASSIGN, {
      id: deal.id,
      ownerId: rep2.user.id,
    });
    expect(same.data!.reassignDeal.version).toBe(2);
  });

  it('a Sales Manager cannot reach another team: their deal is NOT_FOUND, their rep OWNER_NOT_ELIGIBLE', async () => {
    const cebuDeal = await createAs(cebu);
    expect((await gqlAs(manager, REASSIGN, { id: cebuDeal.id, ownerId: rep.user.id })).code).toBe(
      'NOT_FOUND',
    );
    const deal = await createAs(rep);
    expect((await gqlAs(manager, REASSIGN, { id: deal.id, ownerId: cebu.user.id })).code).toBe(
      'OWNER_NOT_ELIGIBLE',
    );
  });

  it('an admin reassigns across teams; a disabled or non-sales account is OWNER_NOT_ELIGIBLE', async () => {
    const admin = await signedInAs(app(), 'REGULAR_ADMIN');
    const deal = await createAs(rep);
    const res = await gqlAs<{ reassignDeal: DealOut }>(admin, REASSIGN, {
      id: deal.id,
      ownerId: cebu.user.id,
    });
    expect(res.data!.reassignDeal.owner.id).toBe(cebu.user.id);
    const disabled = await salesPerson(app(), 'SALES_REP');
    await UserModel.updateOne({ _id: disabled.user.id }, { status: 'DISABLED' });
    expect((await gqlAs(admin, REASSIGN, { id: deal.id, ownerId: disabled.user.id })).code).toBe(
      'OWNER_NOT_ELIGIBLE',
    );
    expect((await gqlAs(admin, REASSIGN, { id: deal.id, ownerId: admin.user.id })).code).toBe(
      'OWNER_NOT_ELIGIBLE',
    );
    expect(
      (await gqlAs(admin, REASSIGN, { id: deal.id, ownerId: '64d0000000000000000000ff' })).code,
    ).toBe('OWNER_NOT_ELIGIBLE');
  });

  it('every account assignableOwners offers a Sales Manager is accepted by reassignDeal', async () => {
    const offered = await gqlAs<{ assignableOwners: { id: string }[] }>(manager, OWNERS);
    const deal = await createAs(manager);
    let v = 1;
    for (const { id } of offered.data!.assignableOwners) {
      const res = await gqlAs<{ reassignDeal: DealOut }>(manager, REASSIGN, {
        id: deal.id,
        ownerId: id,
      });
      expect(res.code, id).toBeNull();
      v = res.data!.reassignDeal.version;
      await DealModel.updateOne({ _id: deal.id }, { ownerId: manager.user.id });
    }
    expect(v).toBeGreaterThan(1);
  });

  it('Sales Rep, Viewer and Support Admin are FORBIDDEN (no deals:reassign)', async () => {
    const deal = await createAs(rep);
    for (const who of [
      rep,
      await signedInAs(app(), 'VIEWER'),
      await signedInAs(app(), 'SUPPORT_ADMIN'),
    ]) {
      expect((await gqlAs(who, REASSIGN, { id: deal.id, ownerId: rep2.user.id })).code).toBe(
        'FORBIDDEN',
      );
    }
  });
});
