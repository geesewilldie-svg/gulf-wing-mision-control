import { test, expect } from "@playwright/test";
import { createHmac } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  createGulfWingReceiver,
  readGulfWingInbox,
} from "../lib/server/gulf-wing-integration";
import { loadGulfWingInbox } from "../lib/server/gulf-wing-inbox-view";
import { fixtureRole, fixtureCookieHeader } from "./helpers/access";
const writeKey = "ab".repeat(32),
  readKey = "cd".repeat(32);
const event = {
  version: 1,
  companyId: "synthetic-company",
  eventId: "event_1",
  eventType: "job.approved",
  jobId: "job_1",
  occurredAt: "2026-11-30T12:00:00.000Z",
};
function signed(
  body: unknown,
  key: string,
  route = "inbox",
  time = String(Math.floor(Date.now() / 1000)),
) {
  const raw = JSON.stringify(body);
  return new Request(
    "https://inbox.example.test/api/integrations/gulf-wing/" + route,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-gw-timestamp": time,
        "x-gw-signature": createHmac("sha256", Buffer.from(key, "hex"))
          .update(time + "." + raw)
          .digest("hex"),
      },
      body: raw,
    },
  );
}
test("separate read key provides company-bound signed snapshots without changing events", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "gw-read-"));
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    GULF_WING_COMPANY_ID: event.companyId,
    GULF_WING_INTEGRATION_KEY: writeKey,
    GULF_WING_INBOX_READ_KEY: readKey,
    GW_SYNC_DATA_DIR: dir,
  };
  try {
    const receiver = createGulfWingReceiver({ env });
    expect(
      (await receiver.handle(signed(event, writeKey, "events"), "events"))
        .status,
    ).toBe(200);
    const query = {
      version: 1,
      companyId: event.companyId,
      nonce: "ef".repeat(16),
    };
    expect(
      (await receiver.handle(signed(query, writeKey), "inbox")).status,
    ).toBe(401);
    expect(
      (await receiver.handle(signed(event, readKey, "events"), "events"))
        .status,
    ).toBe(401);
    expect(
      (
        await receiver.handle(
          signed({ ...query, companyId: "other" }, readKey),
          "inbox",
        )
      ).status,
    ).toBe(400);
    expect(
      (await receiver.handle(signed(query, readKey, "inbox", "1"), "inbox"))
        .status,
    ).toBe(401);
    const browser = signed(query, readKey);
    browser.headers.set("origin", "https://browser.invalid");
    expect((await receiver.handle(browser, "inbox")).status).toBe(403);
    const transport: typeof fetch = async (input, init) =>
      receiver.handle(new Request(String(input), init), "inbox");
    const result = await loadGulfWingInbox({
      env: { ...env, GULF_WING_INBOX_URL: "https://inbox.example.test" },
      fetchImpl: transport,
    });
    expect(result.source).toBe("remote");
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject(event);
    expect(JSON.stringify(result)).not.toContain(readKey);
    expect(readGulfWingInbox({ env })).toHaveLength(1);
    expect((await loadGulfWingInbox({ env })).source).toBe("local");
    expect(
      (
        await createGulfWingReceiver({
          env: { ...env, GULF_WING_INBOX_READ_KEY: writeKey },
        }).handle(signed(query, writeKey), "inbox")
      ).status,
    ).toBe(503);
    // A fresh receiver instance recovers the same durable inbox.
    expect(
      (
        await (
          await createGulfWingReceiver({ env }).handle(
            signed(query, readKey),
            "inbox",
          )
        ).json()
      ).events,
    ).toEqual(result.events);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
test("remote reads refuse unsigned, replayed, wrong-company and oversized replies without fallback", async () => {
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    GULF_WING_COMPANY_ID: event.companyId,
    GULF_WING_INBOX_READ_KEY: readKey,
    GULF_WING_INBOX_URL: "https://inbox.example.test",
  };
  for (const mode of [
    "unsigned",
    "nonce",
    "company",
    "size",
    "redirect",
    "stale",
  ]) {
    const transport: typeof fetch = async (_input, init) => {
      expect(init?.redirect).toBe("error");
      expect(init?.signal).toBeTruthy();
      const request = JSON.parse(String(init?.body));
      const body =
        mode === "size"
          ? "x".repeat(262145)
          : JSON.stringify({
              version: 1,
              companyId: mode === "company" ? "other" : event.companyId,
              nonce: mode === "nonce" ? "ef".repeat(16) : request.nonce,
              service: "nexus",
              events: [],
            });
      const time =
        mode === "stale" ? "1" : String(Math.floor(Date.now() / 1000));
      return new Response(body, {
        status: mode === "redirect" ? 302 : 200,
        headers: {
          "x-gw-timestamp": time,
          "x-gw-signature":
            mode === "unsigned"
              ? ""
              : createHmac("sha256", Buffer.from(readKey, "hex"))
                  .update(time + "." + body)
                  .digest("hex"),
        },
      });
    };
    await expect(
      loadGulfWingInbox({ env, fetchImpl: transport }),
    ).rejects.toMatchObject({ status: 503 });
  }
  let calls = 0;
  await expect(
    loadGulfWingInbox({
      env: { ...env, GULF_WING_INBOX_URL: "http://inbox.example.test" },
      fetchImpl: async () => {
        calls++;
        throw Error();
      },
    }),
  ).rejects.toMatchObject({ status: 503 });
  expect(calls).toBe(0);
});
test("inbox API rejects anonymous, display and foreign-origin access", async ({
  request,
}) => {
  const url = "/api/sync/business/inbox";
  expect((await request.post(url)).status()).toBe(401);
  expect(
    (
      await request.post(url, {
        headers: { cookie: fixtureCookieHeader("display") },
      })
    ).status(),
  ).toBe(403);
  expect(
    (
      await request.post(url, {
        headers: {
          cookie: fixtureCookieHeader("controller"),
          origin: "https://foreign.invalid",
        },
      })
    ).status(),
  ).toBe(403);
  expect((await request.get(url)).status()).toBe(405);
});
test("Co-hosting inbox is explicit, readable and clears stale receipts after failure", async ({
  page,
  context,
}, info) => {
  await fixtureRole(context);
  let calls = 0;
  await page.route("**/api/sync/business/inbox", (route) => {
    calls++;
    return route.fulfill(
      calls === 1
        ? {
            json: {
              companyId: event.companyId,
              source: "remote",
              checkedAt: event.occurredAt,
              events: [{ ...event, receivedAt: event.occurredAt }],
            },
          }
        : { status: 503, json: { error: "Cloud inbox unavailable" } },
    );
  });
  await page.goto("/nexus");
  await page.getByRole("button", { name: "Co-hosting", exact: true }).click();
  const panel = page.getByRole("region", { name: "Employee app event inbox" });
  await expect(panel).toBeVisible();
  expect(calls).toBe(0);
  await panel.getByRole("button", { name: "Read employee app inbox" }).click();
  await expect(panel.getByText("job.approved", { exact: true })).toBeVisible();
  const box = await panel.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  for (const button of await panel.getByRole("button").all()) {
    const b = await button.boundingBox();
    expect(b!.height).toBeGreaterThanOrEqual(44);
  }
  await panel.screenshot({
    path: `artifacts/gulf-wing-inbox/${info.project.name}.png`,
  });
  await panel.getByRole("button", { name: "Read employee app inbox" }).click();
  await expect(panel.getByRole("alert")).toHaveText("Cloud inbox unavailable");
  await expect(panel.getByText("job.approved", { exact: true })).toHaveCount(0);
  await panel.getByRole("button", { name: "Clear inbox view" }).click();
  await expect(panel.getByRole("alert")).toHaveCount(0);
});
