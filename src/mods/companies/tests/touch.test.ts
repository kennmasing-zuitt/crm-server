import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { CUSTOMER_TOUCH_KINDS } from '../index.js';

// Contacts and companies may not import the timeline module, so the customer-touch kinds are
// restated in companies/service/touch.ts. The generated contract is the source of truth.
describe('CUSTOMER_TOUCH_KINDS', () => {
  it('equals the activity kinds of contract/timeline-kinds.json', () => {
    const contract = JSON.parse(readFileSync('contract/timeline-kinds.json', 'utf8')) as {
      kinds: { kind: string; activity: boolean }[];
    };
    const expected = contract.kinds
      .filter((k) => k.activity)
      .map((k) => k.kind)
      .sort();
    expect([...CUSTOMER_TOUCH_KINDS].sort()).toEqual(expected);
  });
});
