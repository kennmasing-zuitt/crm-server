import { describe, expect, it } from 'vitest';

import { aiPort } from '../index.js';

// The "none" answer documented on AiPort (stub and real key store alike).
describe('aiPort: the none case', () => {
  it('forget on a session that holds no key is a no-op and does not throw', async () => {
    await expect(Promise.resolve(aiPort.forget('session-without-a-key'))).resolves.toBe(undefined);
  });
});
