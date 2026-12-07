import { defineConfig, devices } from "@playwright/test";

/**
 * E2E runs the production build of rag-web against the in-memory mock rag-service.
 *
 * A production server (not `next dev`) is used on purpose: streaming behaviour
 * (compression, buffering), runtime env handling and the standalone output are only
 * representative in production, and on-demand dev compilation makes timing flaky.
 * Set E2E_SKIP_BUILD=1 (CI does) to reuse an existing `.next` build.
 *
 * Tests share one mock instance and reset it between tests, so they run serially.
 */
const MOCK_URL = "http://127.0.0.1:18080";
const APP_PORT = 3100;
/** Shared by the mock and the app under test so the API-key path is exercised. Not a secret. */
const E2E_API_KEY = "e2e-only-key";

const captureScreenshots = process.env.CAPTURE_SCREENSHOTS === "1";
const skipBuild = Boolean(process.env.CI || process.env.E2E_SKIP_BUILD);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never" }]]
    : [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://127.0.0.1:${APP_PORT}`,
    colorScheme: "light",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: captureScreenshots
    ? [
        {
          name: "screenshots",
          testMatch: /screenshots\.spec\.ts/,
          use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 860 } },
        },
      ]
    : [
        {
          name: "chromium",
          testIgnore: /screenshots\.spec\.ts/,
          use: { ...devices["Desktop Chrome"] },
        },
      ],
  webServer: [
    {
      command: "node e2e/mock-rag-service.mts",
      url: `${MOCK_URL}/healthz`,
      env: { MOCK_PORT: "18080", MOCK_API_KEY: E2E_API_KEY, MOCK_INGEST_MS: "2500" },
      reuseExistingServer: false,
      stdout: "pipe",
    },
    {
      command: skipBuild ? "pnpm start" : "pnpm build && pnpm start",
      url: `http://127.0.0.1:${APP_PORT}/api/health`,
      env: {
        PORT: String(APP_PORT),
        RAG_API_URL: MOCK_URL,
        RAG_API_KEY: E2E_API_KEY,
      },
      timeout: 240_000,
      reuseExistingServer: false,
      stdout: "pipe",
    },
  ],
});
