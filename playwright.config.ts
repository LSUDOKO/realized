import { defineConfig } from "@playwright/test";

const PORT = Number(process.env.PW_PORT) || 3200;
const URL = `http://localhost:${PORT}`;

/**
 * Page tests run against a production build on the fakes: no key, no network.
 * One worker, because every test shares the one in-memory database.
 */
export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  workers: 1,
  fullyParallel: false,
  reporter: "list",
  timeout: 60_000,
  use: {
    baseURL: URL,
    trace: "off",
    reducedMotion: "reduce",
    // PW_CHANNEL=chrome uses the installed Chrome instead of a download.
    channel: process.env.PW_CHANNEL,
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    {
      name: "phone",
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: `npm run build && npm run start -- -p ${PORT}`,
    url: `${URL}/api/config`,
    timeout: 240_000,
    // Always a fresh server: the tests move the demo clock.
    reuseExistingServer: false,
    env: {
      REALIZED_FAKES: "1",
      REALIZED_DEMO_SEED: "1",
      // A Monday, so a test that moves the clock a day stays inside the week.
      REALIZED_FAKE_NOW: "2026-12-21T12:00:00Z",
      NEXT_PUBLIC_APP_URL: URL,
      // Every test signs in from the same address.
      RATE_LIMIT_SCALE: "1000",
    },
  },
});
