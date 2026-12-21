import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  fullyParallel: false,
  // WebKit on Linux occasionally drops keys in the two-page realtime tests; retry up to twice in CI.
  retries: process.env['CI'] ? 2 : 0,
  reporter: [['list']],
  use: {
    locale: 'pt-BR',
    acceptDownloads: true,
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    serviceWorkers: 'block',
  },
  projects: [
    {
      name: 'chromium',
      use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } },
    },
    {
      name: 'firefox',
      testIgnore: /screenshots/,
      use: {
        browserName: 'firefox',
        viewport: { width: 1440, height: 900 },
        launchOptions: {
          firefoxUserPrefs: { 'browser.download.viewableInternally.enabledTypes': '' },
        },
      },
    },
    {
      name: 'webkit',
      testIgnore: /screenshots/,
      use: { browserName: 'webkit', viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: [
    {
      command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort',
      cwd: 'apps/web',
      env: { OMNORY_API_PROXY: 'http://127.0.0.1:8788' },
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: 'pnpm --filter @omnory/api build && node apps/api/dist/main.js',
      url: 'http://127.0.0.1:8788/v1/health',
      env: {
        PORT: '8788',
        OMNORY_DATABASE_URL:
          process.env['OMNORY_TEST_DATABASE_URL'] ??
          'postgres://omnory:omnory@127.0.0.1:55432/omnory',
        OMNORY_DATABASE_SCHEMA: 'e2e',
        OMNORY_DATABASE_RESET: '1',
        OMNORY_PUBLIC_URL: 'http://127.0.0.1:4173',
        OMNORY_WEBAUTHN_RP_ID: 'localhost',
        OMNORY_WEBAUTHN_ORIGINS: 'http://localhost:4173',
        OMNORY_API_BASE: 'http://127.0.0.1:4173/api',
        OMNORY_MAIL: 'memory',
        OMNORY_BILLING: 'fake',
        OMNORY_BLOB_STORE: 'memory',
        OMNORY_DEV_ROUTES: '1',
        OMNORY_RATE_LIMIT_MULTIPLIER: '50',
        OMNORY_POW_BITS: '8',
        OMNORY_LOG_LEVEL: 'warn',
        OMNORY_PLAN_PRO_LABEL: 'R$ 19/mês',
        OMNORY_PLANS_JSON: JSON.stringify([
          {
            id: 'free',
            name: 'Free',
            limits: {
              storageBytes: 40_000,
              people: 3,
              devices: 5,
              fileBytes: 5_000_000,
              retentionDays: 7,
            },
          },
          {
            id: 'pro',
            name: 'Pro',
            limits: {
              storageBytes: 50_000_000,
              people: 10,
              devices: 10,
              fileBytes: 50_000_000,
              retentionDays: 30,
            },
          },
        ]),
      },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
