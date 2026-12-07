import { phoneToTranscriptionWav, speechWavToPhone } from "./phone-audio.mjs";

const origin = "http://127.0.0.1:8766";
async function worker(route, contentType, body) {
  const result = await fetch(origin + route, {
    method: body === undefined ? "GET" : "POST",
    headers: contentType ? { "content-type": contentType } : {},
    body,
    redirect: "error",
    signal: AbortSignal.timeout(45_000),
  });
  if (!result.ok) throw Error("Local voice worker " + route + " returned HTTP " + result.status + ".");
  return result;
}

try {
  const health = await (await worker("/health")).json();
  if (!health.speech || !health.transcription)
    throw Error("The rehearsal requires local speech and transcription.");

  const checks = [
    { text: "Nexus, can you hear this telephone test?", expect: /\b(?:telephone|phone)\b/i },
    { text: "This is Isabella from Nexus. Your audio is coming through clearly.", expect: /\baudio\b/i },
  ];
  for (const { text, expect } of checks) {
    const response = await worker("/speak", "application/json", JSON.stringify({ text }));
    const phone = speechWavToPhone(Buffer.from(await response.arrayBuffer()));
    const decoded = phoneToTranscriptionWav(phone);
    const result = await (await worker("/transcribe", "audio/wav", decoded)).json();
    if (typeof result.text !== "string" || !expect.test(result.text))
      throw Error("The local transcriber did not recognize the expected rehearsal phrase.");
  }
  console.log("Two local voice samples survived the phone audio format and were transcribed. No phone calls were placed.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
