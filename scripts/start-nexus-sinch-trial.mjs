import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { setTimeout as wait } from "node:timers/promises";
import { configureSinchWebhook, createSinchTrial } from "./nexus-sinch-trial.mjs";

const path = "/voice/sinch";
const retryDelays = [120_000, 180_000];

async function waitForOrigin(connector, signal) {
  let output = "";
  const capture = (data) => { output = (output + data.toString()).slice(-8192); };
  connector.stdout.on("data", capture);
  connector.stderr.on("data", capture);
  try {
    for (let attempt = 0; attempt < 55 && !signal.aborted; attempt++) {
      const result = output.match(/https:\/\/[a-z\d-]+\.trycloudflare\.com\b/i);
      if (result) return result[0];
      await wait(1000, null, { signal }).catch(() => {});
    }
    if (/\b429\b|too many requests/i.test(output)) {
      const error = Error("Cloudflare is still rate-limiting temporary addresses.");
      error.code = "QUICK_TUNNEL_RATE_LIMIT";
      throw error;
    }
    throw Error("Cloudflare did not issue a temporary address.");
  } finally {
    connector.stdout.off("data", capture).resume();
    connector.stderr.off("data", capture).resume();
  }
}

async function openConnector(executable, port, env, stop) {
  for (let attempt = 0; ; attempt++) {
    if (stop.aborted) throw Error("Sinch setup was stopped.");
    const connector = spawn(executable, ["--no-autoupdate", "tunnel", "--protocol", "http2",
      "--url", `http://127.0.0.1:${port}`], { env, windowsHide: true });
    const closed = new AbortController();
    const onClosed = () => closed.abort();
    connector.once("error", onClosed);
    connector.once("close", onClosed);
    try {
      const signal = AbortSignal.any([stop, closed.signal]);
      const origin = await waitForOrigin(connector, signal);
      if (signal.aborted) throw Error("The temporary tunnel closed during startup.");
      return { connector, origin };
    } catch (error) {
      if (!closed.signal.aborted) connector.kill();
      if (stop.aborted) throw Error("Sinch setup was stopped.");
      const delay = retryDelays[attempt];
      if (error.code !== "QUICK_TUNNEL_RATE_LIMIT" || !delay) throw error;
      console.log(`Cloudflare limited new addresses. Waiting ${delay / 1000} seconds before retrying. Keep this window open.`);
      await wait(delay, null, { signal: stop });
    }
  }
}

async function verifyCallback(origin, signal) {
  const check = async (route, method) => fetch(origin + route, {
    method, redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(3500)]),
  }).then((response) => ({ status: response.status, marker: response.headers.get("x-nexus-sinch") })).catch(() => ({}));
  const deadline = performance.now() + 60_000;
  do {
    const [expected, other] = await Promise.all([check(path, "POST"), check("/nexus", "GET")]);
    if (expected.status === 403 && expected.marker === "callback" && other.status === 404 && !other.marker) return;
    if (!signal.aborted && performance.now() < deadline) await wait(3000, null, { signal }).catch(() => {});
  } while (!signal.aborted && performance.now() < deadline);
  throw Error("The temporary Sinch callback did not pass the public route check.");
}

async function run() {
  const executable = process.argv[2];
  if (!executable || process.argv.length !== 3) throw Error("Provide the verified Windows connector path.");
  const { SINCH_PROJECT_ID: project, SINCH_ACCESS_TOKEN: accessToken,
    SINCH_SERVICE_KEY: serviceKey, SINCH_SERVICE_SECRET: serviceSecret, NEXUS_SINCH_OWNER: owner,
    NEXUS_SINCH_NUMBER: number, NEXUS_SINCH_MODEL: model } = process.env;
  for (const key of ["SINCH_ACCESS_TOKEN", "SINCH_SERVICE_SECRET"]) delete process.env[key];
  if (!/^[0-9a-f-]{36}$/i.test(project || "") || !/^[A-Za-z0-9._~+/=-]{16,8192}$/.test(accessToken || ""))
    throw Error("Provide the Sinch project ID and access token.");
  if (!/^[\w][\w.:/-]{0,119}$/.test(model || "")) throw Error("Provide an installed local Ollama chat model.");

  let gateway;
  let allowIncoming = false;
  let incomingUsed = false;
  let outboundUsed = false;
  const front = createServer({ maxHeaderSize: 8192, requestTimeout: 8000, headersTimeout: 5000 }, (req, res) => {
    if (gateway) gateway.server.emit("request", req, res);
    else res.writeHead(503).end();
  });
  front.on("upgrade", (req, socket, head) => {
    if (gateway) gateway.server.emit("upgrade", req, socket, head);
    else socket.destroy();
  });
  front.listen(0, "127.0.0.1");
  await once(front, "listening");
  const connectorEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(systemroot|windir|path|temp|tmp)$/i.test(key)));
  const stop = new AbortController();
  const stopNow = () => stop.abort();
  process.once("SIGINT", stopNow);
  process.once("SIGTERM", stopNow);
  let connector;
  let terminal;
  let deadline;
  try {
    const opened = await openConnector(executable, front.address().port, connectorEnv, stop.signal);
    connector = opened.connector;
    const { origin } = opened;
    connector.once("error", stopNow);
    connector.once("close", stopNow);
    gateway = createSinchTrial({ owner, number, origin, serviceKey, serviceSecret, model }, {
      acceptIncoming() {
        if (!allowIncoming || incomingUsed) return false;
        incomingUsed = true;
        console.log("Nexus received the one permitted signed incoming call.");
        return true;
      },
    });
    console.log("Checking the temporary Sinch callback.");
    await verifyCallback(origin, stop.signal);
    deadline = setTimeout(stopNow, 30 * 60_000);
    try {
      const result = await configureSinchWebhook({
        project, service: serviceKey, token: accessToken, url: origin + path,
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(12_000)]),
      });
      console.log(result === "saved" ? "Sinch saved and verified the Nexus webhook."
        : "The Voice service already has different call behavior. It was left in place.");
    } catch (error) {
      console.log(error.message.startsWith("Sinch ") ? error.message : "The Voice service webhook could not be saved automatically.");
    }
    console.log("Nexus callback URL:");
    console.log(origin + path);
    console.log("Both live tests are off. After confirming the free test number and trial credit, type:");
    console.log("  allow one callback    Accept one incoming call from your verified cell");
    console.log("  call with trial credit    Request one outbound call to that same cell");
    console.log("Leave this window open. The temporary callback lasts up to 30 minutes.");
    const authority = "Bearer " + accessToken;
    terminal = createInterface({ input: process.stdin });
    terminal.once("close", stopNow);
    terminal.on("line", async (line) => {
      if (stop.signal.aborted) return;
      if (line.trim() === "allow one callback" && !incomingUsed) {
        allowIncoming = true;
        console.log("Ready for one incoming call from the verified cell.");
      } else if (line.trim() === "call with trial credit" && !outboundUsed) {
        let body;
        try { body = gateway.prepareOutbound(); }
        catch (error) { console.log(error.message); return; }
        outboundUsed = true;
        try {
          const response = await fetch(`https://voice.api.sinch.com/v2/projects/${project}/calls`, {
            method: "POST", headers: { Authorization: authority, "Content-Type": "application/json" },
            body: JSON.stringify(body), redirect: "error", signal: AbortSignal.any([stop.signal, AbortSignal.timeout(8000)]),
          });
          console.log(response.ok ? "Sinch accepted the call request." : `Sinch declined the call request (HTTP ${response.status}).`);
        } catch {
          console.log("The call request could not be confirmed. Check Sinch before trying again.");
        }
      }
    });
    if (!stop.signal.aborted) await once(stop.signal, "abort");
  } finally {
    clearTimeout(deadline);
    terminal?.close();
    connector?.kill();
    gateway?.closeRelay();
    front.closeAllConnections();
    front.close();
    process.removeListener("SIGINT", stopNow);
    process.removeListener("SIGTERM", stopNow);
  }
}

try { await run(); }
catch (error) { console.error(error.message); process.exitCode = 1; }
