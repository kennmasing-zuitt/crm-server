import { beforeAll, describe, expect, it } from 'vitest';

import { makeCompany } from '../../../test/factories/people.js';
import { useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs, type SignedIn } from '../../../test/session.js';
import { ContactModel } from '../db/contact.model.js';
import { contactInput, CREATE, SET_COMPANY } from './docs.js';
import { contactOf } from './people.js';

// The timeline entry and the domain write share one transaction: when the entry cannot be
// written (here a timeline hook fails), the contact change is rolled back too.
let failing = false;
const { app } = useTestApp({
  timelineHooks: [
    async () => {
      if (failing) throw new Error('timeline hook down');
    },
  ],
});
let agent: SignedIn;

beforeAll(async () => {
  agent = await signedInAs(app(), 'SUPPORT_AGENT');
});

describe('contacts writes are atomic with their timeline entry', () => {
  it('a failed entry leaves no contact behind and no company change', async () => {
    failing = true;
    try {
      const res = await gqlAs(agent, CREATE, { input: contactInput(1) });
      expect(res.code).toBe('INTERNAL_ERROR');
      expect(await ContactModel.countDocuments({ email: contactInput(1).email })).toBe(0);
      const company = await makeCompany();
      const contact = await contactOf(agent.user.id);
      const moved = await gqlAs(agent, SET_COMPANY, {
        id: contact.id,
        v: 1,
        companyId: company.id,
      });
      expect(moved.code).toBe('INTERNAL_ERROR');
      const after = await ContactModel.findById(contact.id).lean();
      expect(after?.companyId).toBeUndefined();
      expect(after?.version).toBe(1);
    } finally {
      failing = false;
    }
    const ok = await gqlAs(agent, CREATE, { input: contactInput(1) });
    expect(ok.errors).toEqual([]);
  });
});
