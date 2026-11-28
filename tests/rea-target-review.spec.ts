import { test, expect } from "@playwright/test";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { reviewReaTarget } from "../lib/rea-target-review";
import { POST } from "../app/api/sync/rea/target/route";
import { token } from "../lib/server/sync-store";
import { fixtureRole } from "./helpers/access";
async function fixture(run: (config: any) => Promise<void>) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "local-model-catalog-"));
  const prior = process.env.GW_SYNC_DATA_DIR,
    model = process.env.GW_NEXUS_MODEL,
    original = globalThis.fetch;
  process.env.GW_SYNC_DATA_DIR = dir;
  process.env.GW_NEXUS_MODEL = "fixture";
  const config = {
    version: 1,
    pairingHash: "a".repeat(64),
    signingSecret: "b".repeat(64),
  };
  try {
    await fs.writeFile(
      path.join(dir, "sync-config.json"),
      JSON.stringify(config),
    );
    await run(config);
  } finally {
    globalThis.fetch = original;
    if (prior === undefined) delete process.env.GW_SYNC_DATA_DIR;
    else process.env.GW_SYNC_DATA_DIR = prior;
    if (model === undefined) delete process.env.GW_NEXUS_MODEL;
    else process.env.GW_NEXUS_MODEL = model;
    await fs.rm(dir, { recursive: true, force: true });
  }
}

test("target format review canonicalizes named HTTPS sites without granting execution or reachability", () => {
  const result = reviewReaTarget("https://EXAMPLE.com:443/a/../report%3Fpart");
  expect(result).toMatchObject({
    version: 1,
    url: "https://example.com/report%3Fpart",
    origin: "https://example.com",
    hostname: "example.com",
    pathname: "/report%3Fpart",
    executionReady: false,
  });
  expect(result.notice).toContain("No DNS lookup");
  expect(result.notice).toContain("does not verify ownership");
  expect(Number.isFinite(Date.parse(result.reviewedAt))).toBe(true);
  expect(reviewReaTarget("https://bücher.de/").hostname).toBe(
    "xn--bcher-kva.de",
  );
});
test("target review rejects credentials, secret/query fragments, local and IP variants, ambiguous URL syntax and limits", () => {
  for (const value of [
    null,
    {},
    "",
    "http://example.com",
    "https:example.com",
    "https:///example.com",
    "https://user:pass@example.com",
    "https://example.com/?token=secret",
    "https://example.com/?",
    "https://example.com/#",
    "https://example.com:444/",
    "https://localhost/",
    "https://printer/",
    "https://127.0.0.1/",
    "https://2130706433/",
    "https://0x7f000001/",
    "https://[::1]/",
    "https://[::ffff:127.0.0.1]/",
    "https://host.local/",
    "https://host.internal/",
    "https://host.home.arpa/",
    "https://host.onion/",
    "https://host.test/",
    "https://example.com./",
    "https://example.com/\\evil",
    "https://example.com/ bad",
    "https://example.com/\u202etest",
    "https://example.com/" + "x".repeat(1001),
  ])
    expect(() => reviewReaTarget(value)).toThrow();
});
test("controller/origin/exact-body guards and URL validation perform no network or settings write", () =>
  fixture(async (config) => {
    let calls = 0;
    global.fetch = async () => {
      calls++;
      throw Error("No network allowed");
    };
    const root = process.env.GW_SYNC_DATA_DIR!,
      before = await fs.readdir(root);
    const send = (
      role: string | null = "controller",
      origin = "http://localhost:3000",
      body: any = {
        action: "review-rea-target",
        url: "https://example.com/path",
      },
    ) =>
      POST(
        new Request("http://localhost:3000/api/sync/rea/target", {
          method: "POST",
          headers: {
            host: "localhost:3000",
            origin,
            "content-type": "application/json",
            ...(role
              ? { cookie: "gw_sync_session=" + token(config, role as any) }
              : {}),
          },
          body: JSON.stringify(body),
        }),
      );
    expect((await send(null)).status).toBe(401);
    expect((await send("display")).status).toBe(403);
    expect((await send("controller", "https://foreign.test")).status).toBe(403);
    for (const body of [
      {
        action: "review-rea-target",
        url: "https://example.com",
        execute: true,
      },
      { action: "inspect", url: "https://example.com" },
      { action: "review-rea-target", url: "https://localhost" },
    ])
      expect((await send("controller", undefined, body)).status).toBe(400);
    const response = await send();
    expect(response.status).toBe(200);
    expect((await response.json()).executionReady).toBe(false);
    expect(calls).toBe(0);
    expect(await fs.readdir(root)).toEqual(before);
  }));
test("compiled target endpoint returns a canonical local review and refuses extra execution fields", async ({
  context,
}) => {
  await fixtureRole(context);
  const response = await context.request.post("/api/sync/rea/target", {
    data: { action: "review-rea-target", url: "https://EXAMPLE.com/a/../b" },
  });
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({
    url: "https://example.com/b",
    origin: "https://example.com",
    executionReady: false,
  });
  expect(
    (
      await context.request.post("/api/sync/rea/target", {
        data: {
          action: "review-rea-target",
          url: "https://example.com/",
          targetId: "caller",
        },
      })
    ).status(),
  ).toBe(400);
});
test("desktop/phone review is explicit, bound to its submitted address and clears on edits, denial or leaving the section", async ({
  page,
  context,
}, info) => {
  await fixtureRole(context);
  let calls = 0,
    mode = "normal";
  let release: (() => Promise<void>) | undefined;
  await page.route("**/api/sync/rea/target", (route) => {
    calls++;
    const body = route.request().postDataJSON();
    expect(Object.keys(body).sort()).toEqual(["action", "url"]);
    if (mode === "hold")
      return new Promise<void>((resolve) => {
        release = async () => {
          await route
            .fulfill({ json: reviewReaTarget(body.url) })
            .catch(() => {});
          resolve();
        };
      });
    if (mode === "denied")
      return route.fulfill({
        status: 403,
        json: { error: "Controller required" },
      });
    return route.fulfill({
      json: reviewReaTarget(
        mode === "mismatch" ? "https://different.example.com/" : body.url,
      ),
    });
  });
  await page.goto("/nexus");
  await page.getByRole("button", { name: "Connections", exact: true }).click();
  await page
    .getByRole("button", { name: "Models and tools", exact: true })
    .click();
  await page
    .getByText("Website inspection target review", { exact: true })
    .click();
  const input = page.getByRole("textbox", {
      name: "REA website target",
      exact: true,
    }),
    submit = page.getByRole("button", {
      name: "Review website target",
      exact: true,
    }),
    result = page.getByRole("region", {
      name: "Reviewed REA website target",
      exact: true,
    });
  expect(calls).toBe(0);
  await input.fill("https://EXAMPLE.com/a/../b");
  await submit.click();
  await expect(result).toContainText("https://example.com/b");
  await expect(result).toContainText("REA browser not connected");
  expect(calls).toBe(1);
  expect(
    await result.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  const form = input.locator("xpath=ancestor::form"),
    label = input.locator("..");
  expect(await form.evaluate((el) => getComputedStyle(el).rowGap)).toBe("16px");
  expect(await label.evaluate((el) => getComputedStyle(el).rowGap)).toBe("8px");
  expect((await submit.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await fs.mkdir("artifacts/rea-target-review", { recursive: true });
  await result.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await result.screenshot({
    path: `artifacts/rea-target-review/${info.project.name}.png`,
  });
  await input.fill("https://example.com/next");
  await expect(result).toHaveCount(0);
  mode = "mismatch";
  await submit.click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Target review response is unsupported" }),
  ).toBeVisible();
  await expect(result).toHaveCount(0);
  mode = "denied";
  await submit.click();
  await expect(
    page.getByRole("status").filter({ hasText: "Controller required" }),
  ).toBeVisible();
  mode = "normal";
  await submit.click();
  await expect(result).toBeVisible();
  await page
    .getByRole("button", { name: "Device access", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Models and tools", exact: true })
    .click();
  await expect(result).toHaveCount(0);
  await expect(input).toHaveValue("");
  mode = "hold";
  await input.fill("https://example.com/old");
  const prior = calls;
  await submit.click();
  await expect.poll(() => calls).toBe(prior + 1);
  await input.fill("https://example.com/edited");
  await release!();
  await expect(result).toHaveCount(0);
  await expect(input).toHaveValue("https://example.com/edited");
  await submit.click();
  await expect.poll(() => calls).toBe(prior + 2);
  await page
    .getByRole("button", { name: "Cancel target review", exact: true })
    .click();
  await release!();
  await expect(result).toHaveCount(0);
  await expect(
    page.getByRole("status").filter({ hasText: "Target review cancelled" }),
  ).toBeVisible();
});
