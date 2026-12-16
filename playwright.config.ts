import { defineConfig, devices } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes, createHash } from "node:crypto";
// Disposable host configuration; never use the operator’s real pairing file in tests.
if (!process.env.GW_SYNC_TEST_ROOT) {
  process.env.GW_SYNC_TEST_ROOT = mkdtempSync(
    path.join(tmpdir(), "gw-sync-e2e-"),
  );
  process.env.GW_SYNC_TEST_CODE = randomBytes(16).toString("hex");
  writeFileSync(
    path.join(process.env.GW_SYNC_TEST_ROOT, "sync-config.json"),
    JSON.stringify({
      version: 1,
      pairingHash: createHash("sha256")
        .update(process.env.GW_SYNC_TEST_CODE)
        .digest("hex"),
      signingSecret: randomBytes(32).toString("hex"),
    }),
    { mode: 0o600 },
  );
}
// An isolated inbox lets browser tests use the real signed receiver. Never
// inherit live inbox settings or point this fixture at an external service.
process.env.GW_SYNC_TEST_INBOX_KEY ||= randomBytes(32).toString("hex");
process.env.GW_SYNC_TEST_PROSPECT_KEY ||= randomBytes(32).toString("hex");
const fixtureInboxCompany = "playwright-inbox-fixture";
export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  // These browser fixtures share one laptop data directory. Keep scenarios
  // sequential; explicit multi-device/concurrent API tests still exercise races.
  workers: 1,
  use: {
    baseURL: "http://127.0.0.1:3000",
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
      : {},
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    {
      name: "mobile",
      use: { ...devices["Galaxy S24"], defaultBrowserType: "chromium" },
    },
  ],
  webServer: {
    command: "npm run start",
    url: "http://127.0.0.1:3000",
    // Always isolate the sync test host from a developer’s running session.
    reuseExistingServer: false,
    env: {
      NEXUS_OPERATIONS_ENV: "test",
      NEXUS_PROSPECT_INTAKE_KEYS: JSON.stringify({
        "gulf-wing-cohosting": process.env.GW_SYNC_TEST_PROSPECT_KEY,
      }),
      GW_SYNC_DATA_DIR: process.env.GW_SYNC_TEST_ROOT!,
      GULF_WING_COMPANY_ID: fixtureInboxCompany,
      GULF_WING_INTEGRATION_KEY: process.env.GW_SYNC_TEST_INBOX_KEY!,
      GULF_WING_INBOX_READ_KEY: "",
      GULF_WING_INBOX_URL: "",
      OLLAMA_MODELS: path.join(process.env.GW_SYNC_TEST_ROOT!, "ollama-models"),
    },
    timeout: 120000,
  },
});
