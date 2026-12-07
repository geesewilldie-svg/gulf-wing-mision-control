import { createServer } from "node:http";
import { pathToFileURL } from "node:url";
import { WebSocketServer } from "ws";
import { createTwilioCallControl, readPhoneConfig, sameSecret } from "./twilio-call-control.mjs";
import { attachPhoneMedia, localPhoneVoice } from "./twilio-call-media.mjs";

const localHost = "127.0.0.1";
const callbackPort = 8770;
const operatorPort = 8771;
const reject = (res, status) => res.writeHead(status, { "Cache-Control": "no-store" }).end();
export function createPhoneGateway(config, {
  providerFetch = fetch,
  voice = localPhoneVoice(config.model),
} = {}) {
  const control = createTwilioCallControl(config, { fetcher: providerFetch, trialAnswer: voice.answer });
  const callbacks = createServer(async (req, res) => {
    try {
      if (req.method !== "POST") return reject(res, 405);
      if (!req.url?.startsWith("/") || req.url.startsWith("//") || req.url.includes("\\"))
        return reject(res, 400);
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 8192) {
          reject(res, 413);
          return;
        }
        chunks.push(chunk);
      }
      const request = new Request(config.origin + req.url, {
        method: req.method, headers: req.headers, body: Buffer.concat(chunks, size),
      });
      const result = await control.webhook(request);
      res.writeHead(result.status, Object.fromEntries(result.headers)).end(await result.text());
    } catch {
      reject(res, 400);
    }
  });
  callbacks.requestTimeout = 15_000;
  callbacks.headersTimeout = 10_000;
  const media = new WebSocketServer({ noServer: true, maxPayload: 8192, perMessageDeflate: false });
  callbacks.on("upgrade", (req, socket, head) => {
    if (media.clients.size || !control.authenticatedUpgrade(req.url, req.headers["x-twilio-signature"])) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.end();
      return;
    }
    media.handleUpgrade(req, socket, head, (ws) => attachPhoneMedia(ws, control, voice));
  });
  const operator = createServer(async (req, res) => {
    if (req.method !== "POST" || req.url !== "/dial" || req.headers.origin ||
        !sameSecret(req.headers.authorization, "Bearer " + config.operator))
      return reject(res, 403);
    try {
      await control.dial();
      reject(res, 202);
    } catch {
      reject(res, 503);
    }
  });
  return { callbacks, operator, media };
}

async function main(args) {
  const config = readPhoneConfig(process.env);
  if (args.length === 0) {
    const { callbacks, operator } = createPhoneGateway(config);
    const failed = () => {
      console.error("A local Nexus phone port is unavailable.");
      callbacks.close();
      operator.close();
      process.exitCode = 1;
    };
    callbacks.once("error", failed);
    operator.once("error", failed);
    callbacks.listen(callbackPort, localHost);
    operator.listen(operatorPort, localHost);
    return;
  }
  if (args.length !== 1 || args[0] !== "--dial-owner")
    throw Error("Use nexus-twilio.mjs or nexus-twilio.mjs --dial-owner.");
  if (config.mode === "twilio-trial")
    throw Error("This trial supports the Nexus conversation on incoming calls. Use Twilio's Console for a sample outgoing call.");
  const response = await fetch(`http://${localHost}:${operatorPort}/dial`, {
    method: "POST",
    headers: { Authorization: "Bearer " + config.operator },
    signal: AbortSignal.timeout(12_000), redirect: "error",
  });
  if (!response.ok) throw Error("Call request was not confirmed. Check the local phone service before retrying.");
  console.log("Twilio accepted a request to call the configured owner number.");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try { await main(process.argv.slice(2)); }
  catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
