import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { assistantModel, createTelnyxAssistantBridge } from "./nexus-telnyx-assistant.mjs";

async function start() {
  const executable = process.argv[2];
  if (!executable || process.argv.length !== 3) throw Error("The Cloudflare connector path is required.");
  const secret = randomBytes(32).toString("hex");
  const server = createTelnyxAssistantBridge({
    secret, owner: process.env.NEXUS_ASSISTANT_VERIFIED_CELL, model: process.env.NEXUS_ASSISTANT_LOCAL_MODEL,
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(systemroot|windir|path|temp|tmp)$/i.test(key)));
  const connector = spawn(executable, ["--no-autoupdate", "tunnel", "--protocol", "http2",
    "--url", `http://127.0.0.1:${server.address().port}`], { env, windowsHide: true });
  let output = "";
  const capture = (data) => { output = (output + data.toString()).slice(-8192); };
  connector.stdout.on("data", capture);
  connector.stderr.on("data", capture);
  const finished = new Promise((resolve) => {
    connector.once("close", resolve);
    connector.once("error", resolve);
  });
  const stop = () => connector.kill();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  let expiry;
  try {
    const issued = await Promise.race([
      (async () => {
        for (let attempt = 0; attempt < 55; attempt++) {
          const match = output.match(/https:\/\/[a-z\d-]+\.trycloudflare\.com\b/i);
          if (match) return match[0];
          await wait(1000, null, { ref: false });
        }
      })(),
      finished.then(() => null),
    ]);
    if (!issued) {
      if (/\b429\b|too many requests/i.test(output)) throw Error("Cloudflare rate-limited temporary addresses. Try again in a few minutes.");
      throw Error("Cloudflare did not issue a temporary address.");
    }

    console.log("Checking the temporary Nexus connection. This may take up to a minute.");
    const probe = async (path, headers) => fetch(issued + path, {
      headers, redirect: "error", signal: AbortSignal.timeout(3500),
    }).then(async (response) => [response.status, await response.json()]).catch(() => []);
    const until = performance.now() + 60_000;
    let ready = false;
    do {
      const [accepted, rejected, unrelated] = await Promise.all([
        probe("/v1/models", { Authorization: "Bearer " + secret }), probe("/v1/models"), probe("/nexus"),
      ]);
      ready = accepted[0] === 200 && accepted[1]?.data?.[0]?.id === assistantModel &&
        rejected[0] === 401 && unrelated[0] === 404;
      if (!ready && performance.now() < until) await wait(3000);
    } while (!ready && performance.now() < until);
    if (!ready) throw Error("The temporary HTTPS address did not pass the private bridge check.");

    expiry = setTimeout(stop, 30 * 60_000);
    console.log("\nPaste these values into Nexus Voice Test in Telnyx:");
    console.log("Base URL: " + issued + "/v1");
    console.log("Model: " + assistantModel);
    console.log("Integration Secret value: " + secret);
    console.log("Enable Forward Metadata. Keep this window open. The private connection ends after 30 minutes.");
    await finished;
  } finally {
    clearTimeout(expiry);
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
    stop();
    server.closeAllConnections();
    server.close();
  }
}

try { await start(); }
catch (error) { console.error(error.message); process.exitCode = 1; }
