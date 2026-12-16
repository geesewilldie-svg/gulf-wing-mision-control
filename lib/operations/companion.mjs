import http from "node:http";
import { executeBrowserCommand } from "./browser-actions.mjs";
import { randomUUID, randomBytes } from "node:crypto";
import { Operations } from "./store.mjs";
import { saveSecret } from "./vault.mjs";
import {
  checkEnvelope,
  commandGate,
  allowedURL,
  fetchBrowserRead,
  sign,
  verify,
} from "./bridge.mjs";
import path from "node:path";
// Opt-in visible isolated business browser. No existing browser profiles, shell,
// personal sessions, OS pointer ownership or automatic registration are exposed.
/** @param {{tenant?: string, store?: Operations, headless?: boolean, validateURL?: (url: string) => Promise<string>}} [options] */
export async function startCompanion({
  tenant,
  store = new Operations(),
  headless = false,
  validateURL,
} = {}) {
  if (!tenant) throw Error("Usage: npm run operations:companion -- COMPANY_ID");
  if ((headless || validateURL) && store.environment !== "test")
    throw Error(
      "Headless/fixture browser injection is restricted to isolated test storage.",
    );
  const validateDestination =
    validateURL || ((url) => allowedURL(url, store.tenant(tenant).domains));
  const profile = store.tenant(tenant);
  if (!profile.domains.length)
    throw Error("Configure exact approved business domains first.");
  const { chromium } = await import("@playwright/test");
  const session = randomUUID(),
    secret = randomBytes(32).toString("hex"),
    credentialRef = "desktop-" + session;
  const context = await chromium.launchPersistentContext(
    path.join(store.root, "business-browser", tenant, session),
    {
      headless,
      acceptDownloads: false,
      serviceWorkers: "block",
      permissions: [],
      args: [
        "--disable-extensions",
        "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
      ],
      ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
        ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
        : {}),
    },
  );
  let stopped = false,
    stopPromise,
    monitor,
    server;
  const acquireCommand = commandGate();
  let page = context.pages()[0] || (await context.newPage());
  function stop() {
    if (stopped) return stopPromise || Promise.resolve();
    stopped = true;
    clearInterval(monitor);
    stopPromise = (async () => {
      store.tx(() => {
        const sessionState = store.get(tenant, "desktop-session", session);
        if (sessionState)
          store.put(tenant, "desktop-session", session, {
            ...sessionState,
            revoked: true,
          });
      });
      await context.close().catch(() => {});
      if (server?.listening)
        await new Promise((resolve) => server.close(resolve));
    })();
    return stopPromise;
  }
  await context.exposeBinding("nexusEmergencyStop", stop);
  await context.addInitScript(() => {
    const emergencyStop = window.nexusEmergencyStop;
    document.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") emergencyStop();
      },
      true,
    );
    document.addEventListener("DOMContentLoaded", () => {
      const badge = document.createElement("div");
      badge.textContent = "NEXUS supervised browser • ESC stops immediately";
      Object.assign(badge.style, {
        position: "fixed",
        top: "0",
        left: "0",
        zIndex: "2147483647",
        background: "#07162b",
        color: "#78e6ff",
        padding: "8px",
        font: "14px sans-serif",
        pointerEvents: "none",
      });
      document.documentElement.append(badge);
    });
  });
  await context.route("**/*", async (route) => {
    try {
      const request = route.request();
      if (request.method() !== "GET" && request.method() !== "HEAD")
        throw Error();
      store.assertRunning(tenant);
      const response = await fetchBrowserRead(
        request.url(),
        store.tenant(tenant).domains,
        await request.allHeaders(),
      );
      await route.fulfill(response);
    } catch {
      await route.abort();
    }
  });
  await context.routeWebSocket("**/*", (socket) => socket.close());
  context.on("page", (p) => {
    if (p !== page) p.close().catch(() => {});
  });
  server = http.createServer(async (req, res) => {
    let raw = "",
      releaseCommand;
    try {
      if (
        stopped ||
        req.method !== "POST" ||
        req.url !== "/command" ||
        req.headers.origin ||
        req.headers.host !== `127.0.0.1:${server.address().port}`
      )
        throw Error();
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 16000) throw Error();
        chunks.push(chunk);
      }
      raw = Buffer.concat(chunks).toString("utf8");
      if (!verify(secret, raw, req.headers["x-nexus-signature"])) throw Error();
      releaseCommand = acquireCommand();
      const v = JSON.parse(raw);
      store.tx(() => checkEnvelope(store, tenant, session, v));
      const j = store.job(tenant, v.jobId);
      if (
        j.state !== "running" ||
        j.lease !== v.lease ||
        j.lease_until < Date.now() ||
        j.action !== "desktop" ||
        j.payload.session !== session ||
        JSON.stringify(j.payload.command) !== JSON.stringify(v.command)
      )
        throw Error();
      store.assertJobPolicy(j);

      const c = v.command;
      await validateDestination(c.url);
      await executeBrowserCommand(
        page,
        c,
        () => {
          store.assertRunning(tenant);
          store.assertJobPolicy(j);
          const active = store.get(tenant, "desktop-session", session);
          if (!active || active.revoked || stopped) throw Error("Stopped");
        },
        validateDestination,
      );
      store.tx(() => {
        store.assertRunning(tenant);
        const active = store.get(tenant, "desktop-session", session);
        if (!active || active.revoked || stopped) throw Error();
        store.put(tenant, "desktop-session", session, {
          ...active,
          lastActivity: Date.now(),
        });
      });
      const receipt = JSON.stringify({
        state: "completed",
        tenant: v.tenant,
        session: v.session,
        jobId: j.id,
        lease: v.lease,
        nonce: v.nonce,
        expires: v.expires,
        commandHash: sign(secret, JSON.stringify(c)),
        type: c.type,
        url: page.url(),
      });
      res.writeHead(200, {
        "content-type": "application/json",
        "X-Nexus-Signature": sign(secret, receipt),
      });
      res.end(receipt);
    } catch {
      res.writeHead(403, { "content-type": "application/json" });
      res.end(
        '{"state":"blocked","reason":"Local permission, page challenge or command validation failed"}',
      );
    } finally {
      releaseCommand?.();
    }
  });
  server.requestTimeout = 5000;
  server.headersTimeout = 5000;
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  saveSecret(store, tenant, credentialRef, secret);
  store.put(tenant, "desktop-session", session, {
    id: session,
    port: server.address().port,
    credentialRef,
    revoked: false,
    expires: Date.now() + 3600000,
    lastActivity: Date.now(),
    mode: "supervised",
    scope: "Isolated browser; GET/HEAD requests only; no OS desktop control",
  });
  monitor = setInterval(() => {
    const s = store.get(tenant, "desktop-session", session);
    if (
      !s ||
      s.revoked ||
      s.expires < Date.now() ||
      Date.now() - s.lastActivity > 300000 ||
      store.globalStop() ||
      store.tenant(tenant).paused
    )
      stop();
  }, 250);
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, stop);
  context.on("close", () => {
    clearInterval(monitor);
    stop();
  });
  console.log(
    "Nexus isolated business browser connected. Session:",
    session,
    "Escape inside the browser or Ctrl+C here revokes it.",
  );

  return { context, server, session, stop };
}
