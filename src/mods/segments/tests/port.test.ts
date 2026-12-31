import { describe, expect, it } from 'vitest';

import { unknownId } from '../../../test/factories/callers.js';
import { useTestDb } from '../../../test/harness.js';
import { segmentsPort } from '../index.js';

// The "none" answer documented on SegmentsPort (stub and real implementation alike).
useTestDb();

describe('segmentsPort: the none case', () => {
  it('evaluate answers null for an unknown or malformed segment id', async () => {
    expect(await segmentsPort.evaluate(unknownId())).toBeNull();
    expect(await segmentsPort.evaluate('not-an-id', { limit: 10, withEmail: true })).toBeNull();
  });
});
