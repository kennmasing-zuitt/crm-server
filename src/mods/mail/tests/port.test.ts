import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';

import { useTestDb } from '../../../test/harness.js';
import { mailPort } from '../index.js';

// The "none" answer documented on MailPort (stub and real adapter alike).
useTestDb();

describe('mailPort: the none case', () => {
  it('send stores nothing and returns [] for no messages', async () => {
    const session = await mongoose.startSession();
    try {
      expect(await mailPort.send([], { session })).toEqual([]);
    } finally {
      await session.endSession();
    }
    expect(await mongoose.connection.collection('outbox_messages').countDocuments()).toBe(0);
  });
});
