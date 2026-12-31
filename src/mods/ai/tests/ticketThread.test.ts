import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeTicket, makeTicketMessage } from '../../../test/factories/service.js';
import { useTestApp } from '../../../test/harness.js';
import { gqlAs, signedInAs } from '../../../test/session.js';
import { canaryKey, okBody, postKey, stubFetch } from './helpers.js';

// draftReply over the real tickets port (DECISIONS 19, item 6): the customer's opening request
// is the first line of the ticket history the provider sees.
const { app } = useTestApp();
afterEach(() => vi.unstubAllGlobals());

const DRAFT = `mutation ($ref: RecordRefInput!) { draftReply(ref: $ref) { text } }`;

describe('draftReply on a new ticket', () => {
  it('sends the opening request, then the replies; internal notes stay out', async () => {
    const t = await makeTicket({ description: 'Hindi ako maka-login sa portal mula kahapon.' });
    await makeTicketMessage({ ticketId: t.doc._id, body: 'Paki-reset po ang password.' });
    await makeTicketMessage({ ticketId: t.doc._id, body: 'VIP, escalate', public: false });
    const agent = await signedInAs(app(), 'SUPPORT_AGENT');
    const set = await postKey(app(), agent.client.cookie, {
      provider: 'OPENAI',
      key: canaryKey().key,
    });
    expect(set.status).toBe(200);
    const seen = stubFetch(() => ({ status: 200, body: okBody.OPENAI('Salamat po.') }));
    const res = await gqlAs<{ draftReply: { text: string } }>(agent, DRAFT, {
      ref: { type: 'TICKET', id: t.id },
    });
    expect(res.errors).toEqual([]);
    expect(res.data?.draftReply.text).toBe('Salamat po.');
    const prompt = seen.calls[0]!.body;
    const opening = prompt.indexOf('Hindi ako maka-login sa portal mula kahapon.');
    expect(opening).toBeGreaterThan(-1);
    expect(prompt.indexOf('Paki-reset po ang password.')).toBeGreaterThan(opening);
    expect(prompt.includes('VIP, escalate')).toBe(false);
  });
});
