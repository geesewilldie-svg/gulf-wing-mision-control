import { test, expect } from "@playwright/test";
import { EventEmitter } from "node:events";
import { request as httpsRequest, createServer } from "node:https";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  pinnedReaHead,
  pinnedReaRequest,
  observeReaTargetHttps,
} from "../lib/server/rea-target-https";
import { reviewReaTarget } from "../lib/rea-target-review";
import { fixtureRole } from "./helpers/access";
const signal = () => new AbortController().signal;
const target = reviewReaTarget("https://example.com/path");
const address = { address: "8.8.8.8", family: 4 as const };
function transport(peer = "8.8.8.8", authorized = true, status = 200) {
  let ended = 0,
    calls = 0;
  let options: any;
  const factory = ((value: any, callback: any) => {
    calls++;
    options = value;
    const socket = Object.assign(new EventEmitter(), {
      authorized,
      remoteAddress: peer,
    });
    const req = Object.assign(new EventEmitter(), {
      setTimeout: () => req,
      destroy: (error?: Error) => {
        if (error) queueMicrotask(() => req.emit("error", error));
        return req;
      },
      end: () => {
        ended++;
        const res = {
          socket,
          statusCode: status,
          rawHeaders: ["content-type", "text/html"],
          headers: {
            "content-type": "text/html",
            "content-length": "12",
            "set-cookie": "PRIVATE_COOKIE",
            location: "https://private.example/PRIVATE_LOCATION",
          },
          destroy: () => {},
        };
        queueMicrotask(() => callback(res));
        return req;
      },
    });
    queueMicrotask(() => {
      req.emit("socket", socket);
      socket.emit("secureConnect");
    });
    return req;
  }) as unknown as typeof httpsRequest;
  return {
    factory,
    get options() {
      return options;
    },
    get ended() {
      return ended;
    },
    get calls() {
      return calls;
    },
  };
}
test("pinned HEAD sends no HTTP before verified TLS/peer, with a fixed context-free request", async () => {
  const mock = transport();
  const result = await pinnedReaHead(target, address, signal(), mock.factory);
  expect(mock.calls).toBe(1);
  expect(mock.ended).toBe(1);
  expect(mock.options).toMatchObject({
    hostname: "example.com",
    servername: "example.com",
    port: 443,
    path: "/path",
    method: "HEAD",
    rejectUnauthorized: true,
    autoSelectFamily: false,
    maxHeaderSize: 8192,
  });
  expect(mock.options.agent.options.keepAlive).toBe(false);
  expect(mock.options.agent.options.proxyEnv).toEqual({
    NODE_ENV: "production",
  });
  expect(mock.options.agent.maxCachedSessions).toBe(0);
  expect(mock.options.headers).toEqual({
    Host: "example.com",
    Accept: "*/*",
    "User-Agent": "NexusTargetCheck/1",
    Connection: "close",
  });
  expect(result).toEqual({
    status: 200,
    contentType: "text/html",
    contentLength: 12,
  });
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE_COOKIE|PRIVATE_LOCATION/);
  let selected: any;
  mock.options.lookup(
    "example.com",
    { all: true },
    (error: any, items: any) => {
      expect(error).toBeNull();
      selected = items;
    },
  );
  expect(selected).toEqual([address]);
  mock.options.lookup("other.example.com", {}, (error: any) =>
    expect(error).toBeTruthy(),
  );
  expect(
    mock.options.checkServerIdentity("wrong.example.com", {
      subjectaltname: "DNS:wrong.example.com",
      subject: { CN: "wrong.example.com" },
    }),
  ).toBeTruthy();
  for (const [peer, authorized] of [
    ["127.0.0.1", true],
    ["8.8.4.4", true],
    ["8.8.8.8", false],
  ] as const) {
    const denied = transport(peer, authorized);
    await expect(
      pinnedReaHead(target, address, signal(), denied.factory),
    ).rejects.toThrow();
    expect(denied.ended).toBe(0);
  }
  const blocked = transport();
  await expect(
    pinnedReaHead(
      target,
      { address: "127.0.0.1", family: 4 },
      signal(),
      blocked.factory,
    ),
  ).rejects.toThrow();
  expect(blocked.calls).toBe(0);
});
test("owned TLS fixture refuses untrusted certificates and trusted-but-wrong peers before any HEAD", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "rea-tls-"));
  const key = path.join(root, "key.pem"),
    cert = path.join(root, "cert.pem");
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      key,
      "-out",
      cert,
      "-days",
      "1",
      "-subj",
      "/CN=example.com",
      "-addext",
      "subjectAltName=DNS:example.com",
    ],
    { stdio: "ignore" },
  );
  let heads = 0;
  const ca = await fs.readFile(cert);
  const server = createServer(
    { key: await fs.readFile(key), cert: ca },
    (_req, res) => {
      heads++;
      res.end();
    },
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as any).port;
  try {
    for (const trusted of [false, true]) {
      const factory = ((options: any, callback: any) =>
        httpsRequest(
          {
            ...options,
            hostname: "127.0.0.1",
            port,
            lookup: undefined,
            ...(trusted ? { ca } : {}),
          },
          callback,
        )) as typeof httpsRequest;
      await expect(
        pinnedReaHead(target, address, signal(), factory),
      ).rejects.toThrow();
    }
    expect(heads).toBe(0);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await fs.rm(root, { recursive: true, force: true });
  }
});
const dns = () => ({
  version: 1 as const,
  url: target.url,
  origin: target.origin,
  hostname: target.hostname,
  checkedAt: new Date().toISOString(),
  state: "public-only" as const,
  answerCount: 1,
  blockedAnswers: 0,
  addresses: [{ ...address, ttl: 1 }],
  executionReady: false as const,
  notice: "fixture",
});
test("fresh DNS gates one HEAD; redirects and private/mixed results never create follow-up requests", async () => {
  let lookups = 0,
    heads = 0,
    status = 302;
  const read = {
    dns: async () => {
      lookups++;
      return dns();
    },
    head: async (current: any, chosen: any) => {
      heads++;
      expect(current.url).toBe(target.url);
      expect(chosen.address).toBe(address.address);
      return { status, contentType: "text/html", contentLength: 12 };
    },
  };
  const redirect = await observeReaTargetHttps(target.url, signal(), read);
  expect(redirect).toMatchObject({
    state: "redirect-refused",
    status: 302,
    executionReady: false,
  });
  expect(lookups).toBe(1);
  expect(heads).toBe(1);
  status = 200;
  expect((await observeReaTargetHttps(target.url, signal(), read)).state).toBe(
    "headers-observed",
  );
  expect(lookups).toBe(2);
  expect(heads).toBe(2);
  const denied = await observeReaTargetHttps(target.url, signal(), {
    ...read,
    dns: async () => ({ ...dns(), state: "blocked" as const, addresses: [] }),
  });
  expect(denied.state).toBe("blocked");
  expect(heads).toBe(2);
  const fail = await observeReaTargetHttps(target.url, signal(), {
    ...read,
    head: async () => {
      throw Error("PRIVATE_TLS_ERROR");
    },
  });
  expect(fail.state).toBe("unavailable");
  expect(JSON.stringify(fail)).not.toContain("PRIVATE_TLS_ERROR");
});
test("unsafe targets, cancellation and concurrent requests are bounded before network effects", async () => {
  let calls = 0;
  const read = {
    dns: async () => {
      calls++;
      return dns();
    },
    head: async () => ({ status: 200, contentType: null, contentLength: null }),
  };
  await expect(
    observeReaTargetHttps("https://localhost", signal(), read),
  ).rejects.toThrow();
  const abort = new AbortController();
  abort.abort();
  await expect(
    observeReaTargetHttps(target.url, abort.signal, read),
  ).rejects.toThrow();
  expect(calls).toBe(0);
  const releases: ((value: any) => void)[] = [];
  const held = {
    ...read,
    dns: () => new Promise<any>((resolve) => releases.push(resolve)),
  };
  const first = observeReaTargetHttps(target.url, signal(), held),
    second = observeReaTargetHttps(target.url, signal(), held);
  await expect(
    observeReaTargetHttps(target.url, signal(), held),
  ).rejects.toMatchObject({ status: 429 });
  for (const release of releases)
    release({ ...dns(), state: "unavailable", addresses: [] });
  await Promise.all([first, second]);
  const controller = new AbortController();
  let finish: ((v: any) => void) | undefined;
  let sends = 0;
  const pending = observeReaTargetHttps(target.url, controller.signal, {
    ...read,
    head: async () => {
      sends++;
      return new Promise<any>((resolve) => (finish = resolve));
    },
  });
  await expect.poll(() => typeof finish).toBe("function");
  controller.abort();
  finish!({ status: 200, contentType: null, contentLength: null });
  await expect(pending).rejects.toMatchObject({ status: 499 });
  expect(sends).toBe(1);
});
test("compiled HTTPS action rejects unsafe targets, display access and caller TLS overrides", async ({
  context,
}) => {
  await fixtureRole(context);
  expect(
    (
      await context.request.post("/api/sync/rea/target", {
        data: { action: "check-rea-target-https", url: "https://localhost/" },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await context.request.post("/api/sync/rea/target", {
        data: {
          action: "check-rea-target-https",
          url: target.url,
          rejectUnauthorized: false,
        },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await context.request.post("/api/sync/rea/target", {
        headers: { origin: "https://foreign.test" },
        data: { action: "check-rea-target-https", url: target.url },
      })
    ).status(),
  ).toBe(403);
  await fixtureRole(context, "display");
  expect(
    (
      await context.request.post("/api/sync/rea/target", {
        data: { action: "check-rea-target-https", url: target.url },
      })
    ).status(),
  ).toBe(403);
});
test("desktop/phone HTTPS action stays explicit and clears stale results after edits", async ({
  page,
  context,
}, info) => {
  await fixtureRole(context);
  let heads = 0,
    status = 200;
  await page.route("**/api/sync/rea/target", (route) => {
    const body = route.request().postDataJSON();
    const review = reviewReaTarget(body.url);
    if (body.action === "review-rea-target")
      return route.fulfill({ json: review });
    if (body.action === "check-rea-target-dns")
      return route.fulfill({ json: { ...dns(), url: review.url } });
    heads++;
    expect(body).toEqual({ action: "check-rea-target-https", url: target.url });
    return route.fulfill({
      json: {
        version: 1,
        url: target.url,
        origin: target.origin,
        hostname: target.hostname,
        checkedAt: new Date().toISOString(),
        state: status === 302 ? "redirect-refused" : "headers-observed",
        status,
        contentType: "text/html",
        contentLength: 12,
        pinnedAddress: address.address,
        executionReady: false,
        notice:
          "One pinned TLS HEAD only; no redirect, page body, browser or REA.",
      },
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
  });
  await input.fill(target.url);
  await page
    .getByRole("button", { name: "Review website target", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Check target HTTPS headers",
      exact: true,
    }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Check target DNS", exact: true })
    .click();
  const button = page.getByRole("button", {
    name: "Check target HTTPS headers",
    exact: true,
  });
  await expect(button).toBeVisible();
  expect(heads).toBe(0);
  await button.click();
  const result = page.getByRole("region", {
    name: "REA target HTTPS observation",
    exact: true,
  });
  await expect(result).toContainText("HTTPS response headers observed");
  await expect(result).toContainText("Status: 200");
  expect(heads).toBe(1);
  expect(
    await result.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  await fs.mkdir("artifacts/rea-target-https", { recursive: true });
  await result.screenshot({
    path: `artifacts/rea-target-https/${info.project.name}.png`,
  });
  status = 302;
  await button.click();
  await expect(result).toContainText("HTTPS redirect refused");
  expect(heads).toBe(2);
  await input.fill("https://example.com/edited");
  await expect(result).toHaveCount(0);
});

test("pinned GET shares TLS-before-send and requests identity encoding", async () => {
  const mock = transport();
  expect(
    await pinnedReaRequest(
      target,
      address,
      signal(),
      "GET",
      async (res) => res.statusCode,
      mock.factory,
    ),
  ).toBe(200);
  expect(mock.options.method).toBe("GET");
  expect(mock.options.headers["Accept-Encoding"]).toBe("identity");
  const wrong = transport("127.0.0.1");
  await expect(
    pinnedReaRequest(
      target,
      address,
      signal(),
      "GET",
      async () => "unreachable",
      wrong.factory,
    ),
  ).rejects.toThrow();
  expect(wrong.ended).toBe(0);
});
