import { test, expect } from "@playwright/test";
import { createHmac, randomBytes } from "node:crypto";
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
test("cancelling an inbox refresh stops the remote request", async () => {
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: "test",
    GULF_WING_COMPANY_ID: event.companyId,
    GULF_WING_INBOX_READ_KEY: readKey,
    GULF_WING_INBOX_URL: "https://inbox.example.test",
  };
  const controller = new AbortController();
  const started = Promise.withResolvers<AbortSignal>();
  const fetchImpl: typeof fetch = async (_input, init) => {
    const signal = init!.signal!;
    return new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), {
        once: true,
      });
      started.resolve(signal);
    });
  };
  const pending = loadGulfWingInbox({
    env,
    fetchImpl,
    signal: controller.signal,
  });
  const remoteSignal = await started.promise;
  controller.abort();
  expect(remoteSignal.aborted).toBe(true);
  await expect(pending).rejects.toMatchObject({ status: 503 });

  let calledAfterAbort = false;
  await expect(
    loadGulfWingInbox({
      env,
      signal: controller.signal,
      fetchImpl: async () => {
        calledAfterAbort = true;
        return new Response(null, { status: 503 });
      },
    }),
  ).rejects.toMatchObject({ status: 503 });
  expect(calledAfterAbort).toBe(false);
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
      calls !== 2
        ? {
            json: {
              companyId: event.companyId,
              source: "remote",
              checkedAt: event.occurredAt,
              events: [
                { ...event, receivedAt: event.occurredAt },
                { ...event, eventId: "event_rework", eventType: "job.rework",
                  receivedAt: event.occurredAt },
                { ...event, eventId: "event_other", jobId: "job_other",
                  eventType: "job.rework", receivedAt: event.occurredAt },
              ],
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
  const filter = panel.getByRole("searchbox", { name: "Find by job or event ID" });
  const typeFilter = panel.getByRole("combobox", { name: "Receipt type" });
  await typeFilter.selectOption("job.rework");
  const typeBox = await typeFilter.boundingBox();
  expect(typeBox!.height).toBeGreaterThanOrEqual(44);
  expect(typeBox!.x + typeBox!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await expect(panel.getByRole("status")).toContainText("Showing 2 of 3");
  await filter.fill(event.jobId);
  await expect(panel.getByRole("status")).toContainText("Showing 1 of 3");
  await expect(panel.getByText("Event: event_rework", { exact: true })).toBeVisible();
  await expect(panel.getByText("job.approved", { exact: true })).toHaveCount(0);
  await typeFilter.selectOption("job.submitted");
  await expect(panel.getByRole("status")).toContainText("No match in this snapshot");
  await typeFilter.selectOption("job.rework");
  await panel.getByRole("button", { name: "Read employee app inbox" }).click();
  await expect(panel.getByRole("alert")).toHaveText("Cloud inbox unavailable");
  await expect(panel.getByText("Event: event_rework", { exact: true })).toHaveCount(0);
  await expect(panel.getByText("job.approved", { exact: true })).toHaveCount(0);
  await panel.getByRole("button", { name: "Read employee app inbox" }).click();
  await expect(filter).toHaveValue(event.jobId);
  await expect(typeFilter).toHaveValue("job.rework");
  await expect(panel.getByText("Event: event_rework", { exact: true })).toBeVisible();
  await expect(panel.getByText("job.approved", { exact: true })).toHaveCount(0);
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await panel.getByRole("button", { name: "Clear inbox view" }).click();
  await panel.getByRole("button", { name: "Read employee app inbox" }).click();
  await expect(filter).toHaveValue("");
  await expect(typeFilter).toHaveValue("");
  await expect(panel.getByRole("status")).toContainText("Showing 3 of 3");
});

test("a signed job receipt reaches the searchable Co-hosting inbox exactly once", async ({
  request,
  page,
  context,
}, info) => {
  const key = process.env.GW_SYNC_TEST_INBOX_KEY;
  if (!key) throw Error("Disposable Nexus inbox fixture key required.");
  const suffix = randomBytes(6).toString("hex");
  const jobId = "job_" + suffix;
  const eventId = "receipt_" + suffix;
  const secondId = "other_" + suffix;
  async function submit(id: string, job: string) {
    const req = signed(
      { ...event, companyId: "playwright-inbox-fixture", eventId: id, jobId: job },
      key!,
      "events",
    );
    const res = await request.post("/api/integrations/gulf-wing/events", {
      headers: Object.fromEntries(req.headers),
      data: await req.text(),
    });
    expect(res.status()).toBe(200);
    return res.json();
  }
  await expect(submit(eventId, jobId)).resolves.toMatchObject({ duplicate: false });
  await expect(submit(eventId, jobId)).resolves.toMatchObject({ duplicate: true });
  await expect(submit(secondId, "other_" + jobId)).resolves.toMatchObject({ duplicate: false });

  await fixtureRole(context);
  await page.goto("/nexus");
  await page.getByRole("button", { name: "Co-hosting", exact: true }).click();
  const panel = page.getByRole("region", { name: "Employee app event inbox" });
  const filter = panel.getByRole("searchbox", { name: "Find by job or event ID" });
  const receipt = panel.getByText("Event: " + eventId, { exact: true });
  const second = panel.getByText("Event: " + secondId, { exact: true });
  await expect(filter).toHaveCount(0);
  await panel.getByRole("button", { name: "Read employee app inbox" }).click();
  await expect(receipt).toHaveCount(1);
  await expect(second).toBeVisible();
  await filter.fill("  " + eventId.toUpperCase() + "  ");
  await expect(receipt).toBeVisible();
  await expect(second).toHaveCount(0);
  await panel.getByRole("button", { name: "Read employee app inbox" }).click();
  await expect(filter).toHaveValue("  " + eventId.toUpperCase() + "  ");
  await expect(receipt).toHaveCount(1);
  await expect(second).toHaveCount(0);
  const box = await filter.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await panel.screenshot({ path: `artifacts/gulf-wing-inbox/reconcile-${info.project.name}.png` });
  await filter.fill("other_" + jobId);
  await expect(receipt).toHaveCount(0);
  await expect(second).toBeVisible();
  await filter.fill("missing_" + suffix);
  await expect(panel.getByRole("status")).toContainText("No match in this snapshot");
  await panel.getByRole("button", { name: "Clear inbox view" }).click();
  await expect(filter).toHaveCount(0);
  await panel.getByRole("button", { name: "Read employee app inbox" }).click();
  await expect(filter).toHaveValue("");
  await expect(receipt).toHaveCount(1);
});
