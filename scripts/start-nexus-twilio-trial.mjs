import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomBytes, scryptSync } from "node:crypto";
import { appendFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { createPhoneGateway } from "./nexus-twilio.mjs";
import { readPhoneConfig } from "./twilio-call-control.mjs";

const loopback = "127.0.0.1";
const callback = "/voice/console-trial";
const expiryMs = 30 * 60_000;
const routeCheckMs = 60_000;
const placeholder = "https://trial-placeholder.example.invalid";

function startCallbackDiagnostics(executable) {
  const file = join(dirname(executable), "trial-callback-status.log");
  const routes = new Set([callback, "/voice/incoming", "/voice/pin", "/voice/turn"]);
  let remaining = 40;
  const write = (line, fileWriter) => {
    try {
      fileWriter(file, `${new Date().toISOString()} ${line}\n`, { mode: 0o600 });
    } catch {
      remaining = 0;
      console.warn("The local phone callback diagnostic could not be saved.");
    }
  };
  write("Public callback ready.", writeFileSync);
  return (req, res) => {
    if (remaining === 0) return;
    remaining--;
    const pathname = req.url?.split("?", 1)[0];
    const route = routes.has(pathname) ? pathname : "other route";
    const method = ["POST", "GET"].includes(req.method) ? req.method : "other method";
    const signature = req.headers["x-twilio-signature"] ? "present" : "absent";
    res.once("finish", () => {
      write(`${method} ${route} HTTP ${res.statusCode} (Twilio signature header ${signature})`, appendFileSync);
    });
  };
}

function configForTrial() {
  const pin = process.env.NEXUS_PHONE_TRIAL_PIN;
  delete process.env.NEXUS_PHONE_TRIAL_PIN;
  if (!/^\d{8}$/.test(pin || "")) throw Error("Choose a PIN with exactly eight digits.");
  const salt = randomBytes(16);
  const verifier = salt.toString("hex") + ":" + scryptSync(pin, salt, 32).toString("hex");
  const config = readPhoneConfig({
    ...process.env,
    NEXUS_PHONE_ENABLED: "1",
    NEXUS_PHONE_MODE: "twilio-trial",
    NEXUS_PHONE_PUBLIC_ORIGIN: placeholder,
    NEXUS_PHONE_PIN_VERIFIER: verifier,
    NEXUS_PHONE_OPERATOR_KEY: randomBytes(32).toString("hex"),
  });
  delete process.env.TWILIO_AUTH_TOKEN;
  return config;
}

function tunnelOrigin(tunnel) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => finish(Error("Cloudflare did not issue a trial URL.")), 55_000);
    let output = "";
    const onData = (data) => {
      output = (output + data.toString()).slice(-4096);
      const origin = output.match(/https:\/\/[a-z\d-]+\.trycloudflare\.com\b/i)?.[0];
      if (origin) finish(null, origin);
    };
    const onClose = () => finish(Error(/\b429\b|too many requests/i.test(output)
      ? "Cloudflare is rate-limiting new trial URLs. Wait a few minutes before restarting the phone trial."
      : "The temporary tunnel closed before it issued a URL."));
    const onError = () => finish(Error("Unable to start the temporary tunnel."));
    function finish(error, origin) {
      clearTimeout(timer);
      tunnel.stdout.off("data", onData);
      tunnel.stderr.off("data", onData);
      tunnel.off("close", onClose);
      tunnel.off("error", onError);
      if (error) reject(error);
      else resolve(origin);
    }
    tunnel.stdout.on("data", onData);
    tunnel.stderr.on("data", onData);
    tunnel.once("close", onClose);
    tunnel.once("error", onError);
  });
}

async function verifyPublicRoute(origin) {
  const post = async (path, expectedStatus, expectedBody) => {
    try {
      const res = await fetch(origin + path, {
        method: "POST", body: new URLSearchParams({ AccountSid: "unverified" }),
        redirect: "error", signal: AbortSignal.timeout(3500),
      });
      const body = await res.text();
      if (res.status === expectedStatus && body === expectedBody) return null;
      return res.status === expectedStatus ? `HTTP ${res.status} with unexpected response` : `HTTP ${res.status}`;
    } catch (error) {
      if (["ENOTFOUND", "EAI_AGAIN"].includes(error.cause?.code)) return "address did not resolve";
      if (error.name === "TimeoutError" || error.cause?.code === "UND_ERR_CONNECT_TIMEOUT") return "request timed out";
      return "connection failed";
    }
  };
  // Quick Tunnel can announce its hostname before public DNS and routing are ready.
  const deadline = performance.now() + routeCheckMs;
  let phone;
  let other;
  do {
    [phone, other] = await Promise.all([
      post(callback, 403, "Rejected"),
      post("/nexus", 404, "Not found"),
    ]);
    if (!phone && !other) return;
    const remaining = deadline - performance.now();
    if (remaining > 0) await wait(Math.min(3000, remaining));
  } while (performance.now() < deadline);
  throw Error(`The temporary public URL could not be verified after one minute (phone route: ${phone ?? "passed"}, unrelated path: ${other ?? "passed"}).`);
}

async function main() {
  const executable = process.argv[2];
  if (!executable || process.argv.length !== 3) throw Error("Cloudflare executable path is required.");
  const config = configForTrial();
  let callbacks;
  let recordCallback;
  const listener = createServer({ maxHeaderSize: 8192, requestTimeout: 10_000, headersTimeout: 8_000 }, (req, res) => {
    if (!callbacks) {
      res.writeHead(503, { "Cache-Control": "no-store" }).end();
      return;
    }
    recordCallback?.(req, res);
    callbacks.emit("request", req, res);
  });
  listener.listen(0, loopback);
  await once(listener, "listening");
  // The tunnel gets network/runtime basics only, never carrier credentials, a PIN, or model configuration.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
    /^(systemroot|windir|path|temp|tmp)$/i.test(name),
  ));
  const child = spawn(executable, [
    "--no-autoupdate", "tunnel", "--protocol", "http2",
    "--url", `http://${loopback}:${listener.address().port}`,
  ], { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  const finished = new Promise((resolve) => {
    child.once("error", resolve);
    child.once("close", resolve);
  });
  let expire;
  const stop = () => child.kill();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    const origin = await tunnelOrigin(child);
    child.stdout.resume();
    child.stderr.resume();
    ({ callbacks } = createPhoneGateway({ ...config, origin }));
    console.log("Checking the temporary public callback. This may take up to a minute.");
    await verifyPublicRoute(origin);
    recordCallback = startCallbackDiagnostics(executable);
    expire = setTimeout(stop, expiryMs);
    console.log("\nPaste this into Twilio's Custom TwiML URL:");
    console.log(origin + callback);
    console.log("\nLeave this window open. The trial endpoint closes after 30 minutes or when you press Ctrl+C.");
    await finished;
  } finally {
    clearTimeout(expire);
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
    stop();
    listener.closeAllConnections();
    listener.close();
  }
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
