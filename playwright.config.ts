import { defineConfig, devices } from '@playwright/test';

/*
 * Browser tests for the front end (`npm run test:ui`).
 *
 * They start their own API and Vite servers on other ports, with an in-memory
 * user database, so they never touch .data/user.db or a running `npm run dev`.
 * The browser is Playwright's Chromium (`npx playwright install chromium`);
 * set PW_CHANNEL=msedge or PW_CHANNEL=chrome to use one already installed.
 */
const API_PORT = 8797;
const WEB_PORT = 5183;

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  fullyParallel: false, // one shared in-memory user
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], channel: process.env.PW_CHANNEL } }],
  webServer: [
    {
      command: 'npx tsx server/index.ts',
      port: API_PORT,
      env: { API_PORT: String(API_PORT), USER_DB: ':memory:', ART_DB: ':memory:' },
      reuseExistingServer: false,
    },
    {
      command: `npx vite --port ${WEB_PORT} --strictPort`,
      port: WEB_PORT,
      // An empty key turns sign-in off for the tests, even when a local .env sets one.
      env: { API_PORT: String(API_PORT), VITE_FIREBASE_API_KEY: '' },
      reuseExistingServer: false,
    },
  ],
});
