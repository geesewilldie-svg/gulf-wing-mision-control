import http from "node:http";
import { test, expect } from "@playwright/test";
import { ownedFixtureRequestGate } from "../lib/server/rea-browser-request-gate";
import { withOwnedReaBrowser } from "../lib/server/owned-rea-browser";
import { ownedBrowserFixtureOptions } from "./helpers/owned-browser-fixture";
const url = "http://127.0.0.1:45678/nexus-rea-self-test/nonce";
test("fixed fixture gate permits one exact GET document and refuses subresources/redirects/reloads", () => {
  const gate = ownedFixtureRequestGate(url);
  for (const event of [
    { resourceType: "Image", request: { url, method: "GET" } },
    {
      resourceType: "Document",
      request: { url: url + "?other", method: "GET" },
    },
    { resourceType: "Document", request: { url, method: "POST" } },
    {
      resourceType: "Document",
      request: {
        url: "http://localhost:45678/nexus-rea-self-test/nonce",
        method: "GET",
      },
    },
    {
      resourceType: "Document",
      request: { url: "https://example.com/", method: "GET" },
    },
  ])
    expect(gate(event)).toBe(false);
  expect(
    gate({ resourceType: "Document", request: { url, method: "GET" } }),
  ).toBe(true);
  expect(
    gate({ resourceType: "Document", request: { url, method: "GET" } }),
  ).toBe(false);
});
test("real owned browser loads its gated fixture and closes the owned listener", async () => {
  let origin = "";
  await withOwnedReaBrowser(
    new AbortController().signal,
    async (fixture) => {
      origin = fixture.origin;
      expect(fixture.url).toContain(fixture.origin);
      expect(fixture.title).toContain("Nexus REA self-test");
      return true;
    },
    ownedBrowserFixtureOptions(),
  );
  await expect(fetch(origin)).rejects.toThrow();
});

test("real fetch, image and navigation attempts are blocked before a second listener receives HTTP", async () => {
  let received = 0;
  const decisions: { type: string; allowed: boolean }[] = [];
  const receiver = http.createServer((_req, res) => {
    received++;
    res.end("unexpected");
  });
  await new Promise<void>((resolve) =>
    receiver.listen(0, "127.0.0.1", resolve),
  );
  const address = receiver.address() as { port: number };
  try {
    await withOwnedReaBrowser(
      new AbortController().signal,
      async (fixture) => {
        const version = (await (
          await fetch(fixture.endpoint + "/json/version")
        ).json()) as { webSocketDebuggerUrl: string };
        const socket = new WebSocket(version.webSocketDebuggerUrl);
        await new Promise<void>((resolve, reject) => {
          socket.addEventListener("open", () => resolve(), { once: true });
          socket.addEventListener(
            "error",
            () => reject(Error("socket failed")),
            { once: true },
          );
        });
        let id = 0;
        const rpc = (method: string, params: unknown, sessionId?: string) =>
          new Promise<any>((resolve, reject) => {
            const requestId = ++id;
            const timer = setTimeout(() => {
              socket.removeEventListener("message", listener);
              reject(Error("test CDP deadline"));
            }, 5000);
            function listener(event: MessageEvent) {
              const data = JSON.parse(String(event.data));
              if (data.id !== requestId) return;
              clearTimeout(timer);
              socket.removeEventListener("message", listener);
              if (data.error) reject(Error("test command failed"));
              else resolve(data.result);
            }
            socket.addEventListener("message", listener);
            socket.send(
              JSON.stringify({ id: requestId, method, params, sessionId }),
            );
          });
        try {
          const attached = await rpc("Target.attachToTarget", {
            targetId: fixture.targetId,
            flatten: true,
          });
          {
            const target = "http://127.0.0.1:" + address.port;
            const probe = await rpc(
              "Runtime.evaluate",
              {
                expression: `Promise.all([fetch(${JSON.stringify(target + "/fetch")}).then(()=>"unexpected",()=>"refused"),new Promise(resolve=>{const image=new Image();image.onload=()=>resolve("unexpected");image.onerror=()=>resolve("refused");image.src=${JSON.stringify(target + "/image")};})])`,
                awaitPromise: true,
                returnByValue: true,
              },
              attached.sessionId,
            );
            expect(probe.result?.value).toEqual(["refused", "refused"]);
            expect(decisions).toContainEqual({ type: "XHR", allowed: false });
            expect(decisions).toContainEqual({ type: "Image", allowed: false });
            expect(received).toBe(0);
          }
          const navigation = await rpc(
            "Page.navigate",
            { url: "http://127.0.0.1:" + address.port + "/blocked" },
            attached.sessionId,
          );
          expect(navigation.errorText).toContain("BLOCKED");
          expect(received).toBe(0);
        } finally {
          socket.close();
        }
      },
      {
        ...ownedBrowserFixtureOptions(),
        testWithoutFixtureCsp: true,
        onRequestDecision: (type, allowed) => decisions.push({ type, allowed }),
      },
    );
  } finally {
    receiver.closeAllConnections();
    await new Promise<void>((resolve) => receiver.close(() => resolve()));
  }
  expect(received).toBe(0);
});
