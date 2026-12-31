import { randomBytes } from 'node:crypto';

import { defineConfig } from 'vitest/config';

// Tests never read .env: every variable they need is set here. The TOTP key is random per run,
// so no key lives in the repository. Each test file uses its own fresh database, named after the
// database in MONGO_URI (src/test/harness.ts). TEST_MONGO_URI points the run at another replica
// set or database name, e.g. a local one.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    // CRM_FAKE_NOW shifts Date for the CI clock job (src/test/setup/clock.ts); a no-op otherwise.
    setupFiles: ['src/test/setup/clock.ts'],
    testTimeout: 20000,
    hookTimeout: 30000,
    env: {
      NODE_ENV: 'test',
      TOTP_ENC_KEY: randomBytes(32).toString('base64'),
      COOKIE_SECURE: 'true',
      APP_ORIGIN: 'https://crm.test',
      MONGO_URI: process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/crm_test?replicaSet=rs0',
    },
  },
});
