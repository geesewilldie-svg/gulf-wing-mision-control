import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomBytes, scryptSync } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { createPhoneGateway } from "./nexus-twilio.mjs";
import { readPhoneConfig } from "./twilio-call-control.mjs";

const loopback = "127.0.0.1";
const callback = "/voice/console-trial";
const expiryMs = 30 * 60_000;
const placeholder = "https://trial-placeholder.example.invalid";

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
    const onClose = () => finish(Error("The temporary tunnel closed before it issued a URL."));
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
  const post = async (path) => {
    const res = await fetch(origin + path, {
      method: "POST", body: new URLSearchParams({ AccountSid: "unverified" }),
      redirect: "error", signal: AbortSignal.timeout(3500),
    });
    const body = await res.text();
    return [res.status, body];
  };
  for (let attempt = 0; attempt < 6; attempt++) {
    const checks = await Promise.all([post(callback), post("/nexus")]).catch(() => null);
    if (checks?.[0]?.[0] === 403 && checks[0][1] === "Rejected" &&
        checks[1][0] === 404 && checks[1][1] === "Not found") return;
    await wait(1000);
  }
  throw Error("The signed phone route could not be verified at the temporary public URL.");
}

async function main() {
  const executable = process.argv[2];
  if (!executable || process.argv.length !== 3) throw Error("Cloudflare executable path is required.");
  const config = configForTrial();
  let callbacks;
  const listener = createServer({ maxHeaderSize: 8192, requestTimeout: 10_000, headersTimeout: 8_000 }, (req, res) => {
    if (!callbacks) {
      res.writeHead(503, { "Cache-Control": "no-store" }).end();
      return;
    }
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
    await verifyPublicRoute(origin);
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
