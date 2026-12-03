import { constants, accessSync } from "node:fs";
import { chromium } from "@playwright/test";

/** Use the test runner's installed Chromium, not an OS launcher or user profile. */
export function ownedBrowserFixtureOptions() {
  const executable =
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || chromium.executablePath();
  try {
    accessSync(executable, constants.X_OK);
  } catch {
    throw Error(
      "Owned browser tests require Playwright Chromium. Run npx playwright install chromium, or set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH to the test binary.",
    );
  }
  return { executable, testNoSandbox: true };
}
