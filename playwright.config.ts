import { defineConfig } from "@playwright/test";

const PORT = 3100;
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
  use: { baseURL: URL, trace: "off", reducedMotion: "reduce" },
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
    reuseExistingServer: !process.env.CI,
    env: {
      REALIZED_FAKES: "1",
      REALIZED_DEMO_SEED: "1",
      NEXT_PUBLIC_APP_URL: URL,
    },
  },
});
