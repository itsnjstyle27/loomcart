import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests against a running app with the seeded demo data.
 *
 *  - Locally: reuses the dev server on :3000 (or starts one) and drives the installed Google
 *    Chrome (`PLAYWRIGHT_CHANNEL=chrome`, the default off CI), so no browser download is needed.
 *  - CI: builds and starts the production server and uses Playwright's bundled Chromium.
 *
 * A setup project signs in once per role and saves the session, so specs do not hammer the
 * login rate limiter. Specs run serially: they share the demo account, its bag and stock.
 */
const CI = Boolean(process.env.CI);
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const channel = CI ? undefined : (process.env.PLAYWRIGHT_CHANNEL ?? "chrome");

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: CI ? 1 : 0,
  forbidOnly: CI,
  reporter: CI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    actionTimeout: 15_000,
    navigationTimeout: 60_000,
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/, use: { ...devices["Desktop Chrome"], channel } },
    { name: "desktop", dependencies: ["setup"], testIgnore: /auth\.setup\.ts/, use: { ...devices["Desktop Chrome"], channel } },
    { name: "mobile", dependencies: ["setup"], testMatch: /storefront\.spec\.ts/, use: { ...devices["Pixel 7"], channel } },
  ],
  webServer: {
    command: CI ? "pnpm start:standalone" : "pnpm dev",
    url: `${baseURL}/api/health`,
    reuseExistingServer: !CI,
    timeout: 240_000,
  },
});
