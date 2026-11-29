import { test, expect } from "@playwright/test";
import { Resolver } from "node:dns/promises";
import { createSocket } from "node:dgram";
import {
  publicReaAddress,
  resolveReaDns,
  observeReaTargetDns,
} from "../lib/server/rea-target-dns";
import { POST } from "../app/api/sync/rea/target/route";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { token } from "../lib/server/sync-store";
import { fixtureRole } from "./helpers/access";
import { reviewReaTarget } from "../lib/rea-target-review";
const signal = () => new AbortController().signal;
test("address profile conservatively rejects private, transition and special-use IPv4/IPv6", () => {
  for (const address of [
    "8.8.8.8",
    "1.1.1.1",
    "93.184.216.34",
    "2001:4860:4860::8888",
    "2606:4700:4700::1111",
  ])
    expect(publicReaAddress(address)).toBe(true);
  for (const address of [
    "0.1.2.3",
    "10.0.0.1",
    "100.64.0.1",
    "100.127.255.255",
    "127.0.0.1",
    "169.254.169.254",
    "172.16.0.1",
    "172.31.255.255",
    "192.0.0.9",
    "192.0.2.1",
    "192.88.99.1",
    "192.168.0.1",
    "198.18.0.1",
    "198.51.100.1",
    "203.0.113.1",
    "224.0.0.1",
    "255.255.255.255",
    "::",
    "::1",
    "::ffff:8.8.8.8",
    "64:ff9b::808:808",
    "fc00::1",
    "fe80::1",
    "ff02::1",
    "2001::1",
    "2001:20::1",
    "2001:db8::1",
    "2002:808:808::1",
    "3fff::1",
    "5f00::1",
    "2001:4860::1%lo",
    "invalid",
  ])
    expect(publicReaAddress(address)).toBe(false);
  expect(publicReaAddress("172.15.255.255")).toBe(true);
  expect(publicReaAddress("172.32.0.1")).toBe(true);
  expect(publicReaAddress("100.63.255.255")).toBe(true);
  expect(publicReaAddress("100.128.0.1")).toBe(true);
});
test("DNS observation deduplicates public answers and withholds every address on mixed/private coverage", async () => {
  const good = await observeReaTargetDns(
    "https://EXAMPLE.com/path",
    signal(),
    async (host) => {
      expect(host).toBe("example.com");
      return [
        { address: "8.8.8.8", family: 4, ttl: 50 },
        { address: "8.8.8.8", family: 4, ttl: 5 },
        { address: "2001:4860:4860::8888", family: 6, ttl: 20 },
        {
          address: "2001:4860:4860:0000:0000:0000:0000:8888",
          family: 6,
          ttl: 10,
        },
      ];
    },
  );
  expect(good).toMatchObject({
    state: "public-only",
    url: "https://example.com/path",
    answerCount: 2,
    executionReady: false,
    blockedAnswers: 0,
  });
  expect(good.addresses.map((a) => a.ttl)).toEqual([5, 10]);
  const mixed = await observeReaTargetDns(
    "https://example.com",
    signal(),
    async () => [
      { address: "8.8.8.8", family: 4, ttl: 1 },
      { address: "127.0.0.1", family: 4, ttl: 1 },
    ],
  );
  expect(mixed).toMatchObject({
    state: "blocked",
    answerCount: 2,
    blockedAnswers: 1,
    addresses: [],
    executionReady: false,
  });
  expect(JSON.stringify(mixed)).not.toContain("127.0.0.1");
  for (const lookup of [
    async () => [],
    async () => {
      throw Error("PRIVATE_DNS_DETAIL");
    },
    async () =>
      Array.from({ length: 65 }, () => ({
        address: "8.8.8.8",
        family: 4 as const,
        ttl: 1,
      })),
    async () => [{ address: "8.8.8.8", family: 6 as const, ttl: 1 }],
  ]) {
    const result = await observeReaTargetDns(
      "https://example.com",
      signal(),
      lookup,
    );
    expect(result.state).toBe("unavailable");
    expect(result.addresses).toEqual([]);
    expect(JSON.stringify(result)).not.toContain("PRIVATE_DNS_DETAIL");
  }
});
test("both DNS families are required; only ENODATA counts as absent family and cancellation releases queries", async () => {
  const fake = {
    resolve4: async () => [{ address: "8.8.8.8", ttl: 10 }],
    resolve6: async () => {
      throw { code: "ENODATA" };
    },
    cancel: () => {},
  } as unknown as Resolver;
  expect(await resolveReaDns("example.com", signal(), fake)).toEqual([
    { address: "8.8.8.8", ttl: 10, family: 4 },
  ]);
  const partial = {
    ...fake,
    resolve6: async () => {
      throw { code: "ETIMEOUT" };
    },
  } as unknown as Resolver;
  await expect(
    resolveReaDns("example.com", signal(), partial),
  ).rejects.toMatchObject({ reason: "timeout" });
  const socket = createSocket("udp4");
  await new Promise<void>((resolve) => socket.bind(0, "127.0.0.1", resolve));
  const address = socket.address();
  const resolver = new Resolver({ timeout: 2000, tries: 1 });
  resolver.setServers([`127.0.0.1:${address.port}`]);
  const abort = new AbortController();
  const pending = resolveReaDns("example.com", abort.signal, resolver);
  abort.abort();
  try {
    await expect(pending).rejects.toThrow();
  } finally {
    socket.close();
  }
});
test("real DNS codec observes both owned UDP fixture families without target connections", async () => {
  const socket = createSocket("udp4");
  let queries = 0;
  socket.on("message", (message, remote) => {
    let end = 12;
    while (message[end] !== 0) end += message[end] + 1;
    end++;
    const type = message.readUInt16BE(end),
      question = message.subarray(12, end + 4);
    queries++;
    const address =
      type === 1
        ? Buffer.from([8, 8, 8, 8])
        : Buffer.from("20014860486000000000000000008888", "hex");
    const header = Buffer.alloc(12);
    message.copy(header, 0, 0, 2);
    header.writeUInt16BE(0x8180, 2);
    header.writeUInt16BE(1, 4);
    header.writeUInt16BE(1, 6);
    const answer = Buffer.alloc(12 + address.length);
    answer.writeUInt16BE(0xc00c, 0);
    answer.writeUInt16BE(type, 2);
    answer.writeUInt16BE(1, 4);
    answer.writeUInt32BE(60, 6);
    answer.writeUInt16BE(address.length, 10);
    address.copy(answer, 12);
    socket.send(
      Buffer.concat([header, question, answer]),
      remote.port,
      remote.address,
    );
  });
  await new Promise<void>((resolve) => socket.bind(0, "127.0.0.1", resolve));
  const resolver = new Resolver({ timeout: 2000, tries: 1 });
  resolver.setServers([`127.0.0.1:${socket.address().port}`]);
  try {
    const result = await observeReaTargetDns(
      "https://example.com/private-path",
      signal(),
      (host, current) => resolveReaDns(host, current, resolver),
    );
    expect(result).toMatchObject({
      state: "public-only",
      answerCount: 2,
      executionReady: false,
    });
    expect(result.addresses.map((a) => a.family)).toEqual([4, 6]);
    expect(queries).toBe(2);
  } finally {
    resolver.cancel();
    await new Promise<void>((resolve) => socket.close(() => resolve()));
  }
});
test("unanswered real resolver queries stop at the outer cooperative deadline", async () => {
  const socket = createSocket("udp4");
  await new Promise<void>((resolve) => socket.bind(0, "127.0.0.1", resolve));
  const resolver = new Resolver({ timeout: 15000, tries: 1 });
  resolver.setServers([`127.0.0.1:${socket.address().port}`]);
  const started = performance.now();
  try {
    const result = await observeReaTargetDns(
      "https://example.com",
      signal(),
      (host, current) => resolveReaDns(host, current, resolver),
    );
    expect(result.state).toBe("unavailable");
    expect(result.addresses).toEqual([]);
    expect(performance.now() - started).toBeLessThan(10000);
  } finally {
    resolver.cancel();
    await new Promise<void>((resolve) => socket.close(() => resolve()));
  }
});
test("URL validation precedes DNS and concurrent lookups are bounded without accepting partial results", async () => {
  let calls = 0;
  await expect(
    observeReaTargetDns("https://localhost", signal(), async () => {
      calls++;
      return [];
    }),
  ).rejects.toThrow();
  expect(calls).toBe(0);
  const releases: ((v: any) => void)[] = [];
  const lookup = () => new Promise<any>((resolve) => releases.push(resolve));
  const first = observeReaTargetDns("https://example.com", signal(), lookup),
    second = observeReaTargetDns("https://example.com", signal(), lookup);
  await expect(
    observeReaTargetDns("https://example.com", signal(), lookup),
  ).rejects.toMatchObject({ status: 429 });
  for (const release of releases)
    release([{ address: "8.8.8.8", family: 4, ttl: 1 }]);
  await Promise.all([first, second]);
  expect(
    (await observeReaTargetDns("https://example.com", signal(), async () => []))
      .state,
  ).toBe("unavailable");
});
test("DNS action retains controller/origin/exact-body gates before resolver access", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "rea-dns-"));
  const prev = process.env.GW_SYNC_DATA_DIR;
  process.env.GW_SYNC_DATA_DIR = root;
  const config = {
    version: 1 as const,
    pairingHash: "a".repeat(64),
    signingSecret: "b".repeat(64),
  };
  await fs.writeFile(
    path.join(root, "sync-config.json"),
    JSON.stringify(config),
  );
  const send = (
    role: string | null = "controller",
    origin = "http://localhost:3000",
    url = "https://localhost",
    extra: any = {},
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
        body: JSON.stringify({ action: "check-rea-target-dns", url, ...extra }),
      }),
    );
  try {
    expect((await send(null)).status).toBe(401);
    expect((await send("display")).status).toBe(403);
    expect((await send("controller", "https://foreign.test")).status).toBe(403);
    expect((await send()).status).toBe(400);
    expect(
      (
        await send("controller", undefined, "https://example.com", {
          resolver: "caller",
        })
      ).status,
    ).toBe(400);
  } finally {
    if (prev === undefined) delete process.env.GW_SYNC_DATA_DIR;
    else process.env.GW_SYNC_DATA_DIR = prev;
    await fs.rm(root, { recursive: true, force: true });
  }
});
test("compiled DNS action rejects an unsafe host and caller-selected resolvers", async ({
  context,
}) => {
  await fixtureRole(context);
  expect(
    (
      await context.request.post("/api/sync/rea/target", {
        data: { action: "check-rea-target-dns", url: "https://localhost/" },
      })
    ).status(),
  ).toBe(400);
  expect(
    (
      await context.request.post("/api/sync/rea/target", {
        data: {
          action: "check-rea-target-dns",
          url: "https://example.com",
          resolver: "127.0.0.1",
        },
      })
    ).status(),
  ).toBe(400);
});
test("desktop/phone DNS is explicit, target-bound and cleared on edits or mismatched responses", async ({
  page,
  context,
}, info) => {
  await fixtureRole(context);
  let dnsCalls = 0,
    mode = "public-only";
  await page.route("**/api/sync/rea/target", (route) => {
    const body = route.request().postDataJSON(),
      review = reviewReaTarget(body.url);
    if (body.action === "review-rea-target")
      return route.fulfill({ json: review });
    dnsCalls++;
    expect(body).toEqual({
      action: "check-rea-target-dns",
      url: "https://example.com/",
    });
    return route.fulfill({
      json: {
        version: 1,
        url: mode === "mismatch" ? "https://other.example.com/" : review.url,
        origin: review.origin,
        hostname: review.hostname,
        checkedAt: new Date().toISOString(),
        state: mode === "mismatch" ? "public-only" : mode,
        answerCount: 1,
        blockedAnswers: mode === "blocked" ? 1 : 0,
        addresses:
          mode === "blocked"
            ? []
            : [{ address: "8.8.8.8", family: 4, ttl: 10 }],
        executionReady: false,
        notice:
          "DNS observation only; no target HTTP/browser/REA request was made.",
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
    }),
    review = page.getByRole("button", {
      name: "Review website target",
      exact: true,
    }),
    dns = page.getByRole("button", { name: "Check target DNS", exact: true }),
    region = page.getByRole("region", {
      name: "REA target DNS observation",
      exact: true,
    });
  await input.fill("https://example.com");
  await review.click();
  await expect(dns).toBeVisible();
  expect(dnsCalls).toBe(0);
  await dns.click();
  await expect(region).toContainText("Public-only DNS observation");
  expect(dnsCalls).toBe(1);
  expect(
    await region.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  await fs.mkdir("artifacts/rea-target-dns", { recursive: true });
  await region.screenshot({
    path: `artifacts/rea-target-dns/${info.project.name}.png`,
  });
  mode = "blocked";
  await dns.click();
  await expect(region).toContainText("DNS target blocked");
  await expect(region).not.toContainText("8.8.8.8");
  await input.fill("https://example.com/edited");
  await expect(region).toHaveCount(0);
  await input.fill("https://example.com");
  await review.click();
  mode = "mismatch";
  await dns.click();
  await expect(region).toHaveCount(0);
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "Target DNS response is unsupported" }),
  ).toBeVisible();
});

test("DNS failures project bounded reason categories and withhold partial answers", async () => {
  for (const [code, reason] of [
    ["ECONNREFUSED", "resolver-refused"],
    ["EREFUSED", "resolver-refused"],
    ["ETIMEOUT", "timeout"],
    ["ENOTFOUND", "name-not-found"],
    ["PRIVATE_UNKNOWN_CODE", "incomplete"],
  ]) {
    const resolver = {
      resolve4: async () => [{ address: "8.8.8.8", ttl: 10 }],
      resolve6: async () => {
        throw { code, message: "PRIVATE_RESOLVER_DETAIL" };
      },
      cancel: () => {},
    } as unknown as Resolver;
    const result = await observeReaTargetDns(
      "https://example.com/",
      signal(),
      (host, sig) => resolveReaDns(host, sig, resolver),
    );
    expect(result.state).toBe("unavailable");
    expect(result.failureReason).toBe(reason);
    expect(result.addresses).toEqual([]);
    expect(JSON.stringify(result)).not.toContain("PRIVATE_");
  }
  expect(
    (
      await observeReaTargetDns(
        "https://example.com/",
        signal(),
        async () => [],
      )
    ).failureReason,
  ).toBe("no-addresses");
  expect(
    (
      await observeReaTargetDns("https://example.com/", signal(), async () => [
        { address: "8.8.8.8", family: 4, ttl: -1 },
      ])
    ).failureReason,
  ).toBe("unsupported");
});
