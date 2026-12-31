import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';

import {
  makeCaller,
  makeKeylessCaller,
  makeTimelineEntry,
  unknownId,
} from '../../../test/factories/callers.js';
import { useTestDb } from '../../../test/harness.js';
import { ticketsPort } from '../index.js';

// The "none" answers documented on TicketsPort (stub and real implementation alike).
useTestDb();

describe('ticketsPort: the none cases', () => {
  it('canRead is false for an unknown id, a malformed id and a caller without the key', async () => {
    const { caller } = makeCaller(['tickets:read']);
    expect(await ticketsPort.canRead(caller, unknownId())).toBe(false);
    expect(await ticketsPort.canRead(caller, 'not-an-id')).toBe(false);
    expect(await ticketsPort.canRead(makeKeylessCaller().caller, unknownId())).toBe(false);
  });

  it('describe and search answer [] with nothing to show', async () => {
    const { caller } = makeCaller(['tickets:read']);
    expect(await ticketsPort.describe(caller, [unknownId()])).toEqual([]);
    expect(await ticketsPort.search(caller, 'login', 8)).toEqual([]);
    expect(await ticketsPort.search(makeKeylessCaller().caller, 'login', 8)).toEqual([]);
  });

  it('breachingFor and messagesFor answer [] with no tickets, and [] without the key', async () => {
    const { caller } = makeCaller(['tickets:read']);
    expect(await ticketsPort.breachingFor(caller)).toEqual([]);
    expect(await ticketsPort.messagesFor(caller, unknownId())).toEqual([]);
    expect(await ticketsPort.breachingFor(makeKeylessCaller().caller, 5)).toEqual([]);
  });

  it('stats counts zero with no tickets', async () => {
    expect(await ticketsPort.stats({ start: '2026-12-01', end: '2026-12-31' })).toEqual({
      opened: 0,
      slaDue: 0,
      slaMet: 0,
      csatCount: 0,
      csatSum: 0,
    });
  });

  it('onTimeline does nothing (and does not throw) for refs to unknown tickets', async () => {
    const session = await mongoose.startSession();
    try {
      await expect(ticketsPort.onTimeline(makeTimelineEntry(), { session })).resolves.toBe(
        undefined,
      );
    } finally {
      await session.endSession();
    }
  });
});
