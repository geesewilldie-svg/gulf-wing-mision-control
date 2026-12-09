import { test, expect, request as playwrightRequest } from "@playwright/test";
import { fixtureCookie, fixtureRole } from "./helpers/access";
import { openAssistant } from "./helpers/assistant";

const endpoint = "/api/sync/nexus/rea/reconstruct";

test("REA bridge uses the existing controller cookie without widening its path", async ({
  baseURL, request,
}) => {
  const post = async (role?: "controller" | "display") => {
    const session = await playwrightRequest.newContext({
      baseURL,
      storageState: { cookies: role ? [fixtureCookie(role)] : [], origins: [] },
    });
    try {
      // The real endpoint returns before any target or network work.
      const res = await session.post(endpoint, { data: {} });
      return { status: res.status(), body: await res.json() };
    } finally {
      await session.dispose();
    }
  };

  expect(await post()).toMatchObject({
    status: 401, body: { error: expect.stringContaining("Pair this device") },
  });
  expect(await post("display")).toMatchObject({
    status: 403, body: { error: expect.stringContaining("display only") },
  });
  expect(await post("controller")).toMatchObject({
    status: 400, body: { error: "Invalid reconstruction request fields." },
  });

  expect(await request.post(endpoint, {
    headers: { origin: "https://fixture.invalid" }, data: {},
  }).then((response) => response.status())).toBe(403);
});

test("the mounted assistant panel sends a one-page request and renders evidence", async ({
  page, context,
}) => {
  await fixtureRole(context);
  await page.route("**" + endpoint, async (route) => {
    const request = route.request().postDataJSON();
    expect(request).toMatchObject({
      targetUrl: "https://fixture.invalid/owned-page",
      scope: "public", maxPages: 1, maxDurationMs: 60000,
    });
    await route.fulfill({ json: {
      job: {
        request, stage: "specifying", evidence: [{
          kind: "dom", artifactId: "fixture-only", sourceUrl: request.targetUrl,
          sha256: "a".repeat(64),
        }],
      },
    } });
  });
  await page.goto("/nexus");
  await openAssistant(page);
  const panel = page.getByRole("region", { name: "NEXUS REA source inspection" });
  await panel.getByLabel("Public website URL").fill("https://fixture.invalid/owned-page");
  await panel.getByRole("button", { name: "Inspect source" }).click();
  await expect(panel.getByRole("status")).toContainText("Evidence records: 1");
  await expect(panel.getByRole("status")).toContainText("specifying");
  await expect(panel.getByRole("status")).toContainText("https://fixture.invalid/owned-page");
});
