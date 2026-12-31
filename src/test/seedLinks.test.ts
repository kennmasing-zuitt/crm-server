import { describe, expect, it } from 'vitest';

import { activityLinks, storedLinks } from './seed/activityLinks.js';

// The activities seed links its 300 rows through seed/links.json (a mirror: activities may not
// import contacts, companies or the deals seed data). Drift from the real seeds fails here.
describe('activities/seed/links.json', () => {
  it('equals what SEED_COMPANIES, SEED_CONTACTS and the deals seed JSON generate', () => {
    // Regenerate: npx tsx src/test/seed/activityLinks.ts --write && npx prettier --write <file>
    expect(storedLinks()).toEqual(JSON.parse(JSON.stringify(activityLinks())));
  });
});
