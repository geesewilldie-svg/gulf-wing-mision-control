import { phoneToTranscriptionWav, speechWavToPhone } from "./phone-audio.mjs";

const sampleRate = 8_000;
const quietTail = 5_600;
const maxTurn = 96_000;
const id = /^MZ[\da-f]{32}$/i;
const base64 = /^[\da-z+/]+={0,2}$/i;

function hasVoice(frame) {
  let loud = 0;
  for (const byte of frame) {
    const code = ~byte & 0xff;
    const magnitude = ((((code & 0x0f) << 3) + 132) << ((code >> 4) & 7)) - 132;
    if (magnitude >= 480) loud++;
  }
  return loud > frame.length / 9;
}

export function localPhoneVoice(model) {
  async function post(url, body, type, signal) {
    const response = await fetch(url, {
      method: "POST", body, headers: { "Content-Type": type },
      signal: AbortSignal.any([signal, AbortSignal.timeout(28_000)]), redirect: "error",
    });
    if (!response.ok) throw Error("Local voice or model is unavailable.");
    return response;
  }
  return {
    async speak(text, signal) {
      const response = await post("http://127.0.0.1:8766/speak", JSON.stringify({ text }), "application/json", signal);
      return speechWavToPhone(Buffer.from(await response.arrayBuffer()));
    },
    async transcribe(phone, signal) {
      const audio = phoneToTranscriptionWav(phone);
      const response = await post("http://127.0.0.1:8766/transcribe", audio, "audio/wav", signal);
      const result = await response.json();
      return typeof result.text === "string" ? result.text.trim().slice(0, 1000) : "";
    },
    async answer(messages, signal) {
      const response = await post(
        "http://127.0.0.1:11434/api/chat",
        JSON.stringify({
          model, stream: false, options: { num_predict: 100 },
          messages: [
            { role: "system", content: "You are Nexus, speaking briefly on a phone call. You have no tools or private workspace data on this call. Never claim you made changes or contacted anyone. Answer naturally in two short sentences." },
            ...messages,
          ],
        }),
        "application/json", signal,
      );
      const result = await response.json();
      return typeof result.message?.content === "string" ? result.message.content.trim().slice(0, 480) : "";
    },
  };
}

export function attachPhoneMedia(socket, control, voice) {
  const cancel = new AbortController();
  let stream;
  let playing;
  let closed = false;
  let busy = false;
  let sequence = 0;
  let parts = [];
  let size = 0;
  let voiced = 0;
  let quiet = 0;
  const history = [];
  const begin = setTimeout(() => close(1008), 5000);
  const duration = setTimeout(() => close(1000), 180_000);
  function cleanup() {
    if (closed) return;
    closed = true;
    cancel.abort();
    clearTimeout(begin);
    clearTimeout(duration);
  }
  function close(code) {
    cleanup();
    socket.close(code);
  }
  function send(event, value) {
    if (closed || socket.readyState !== 1 || socket.bufferedAmount > 512_000)
      throw Error("Phone audio stream is unavailable.");
    socket.send(JSON.stringify({ event, streamSid: stream, ...value }));
  }
  async function play(text) {
    const phone = await voice.speak(text, cancel.signal);
    for (let i = 0; i < phone.length; i += 3200)
      send("media", { media: { payload: phone.subarray(i, i + 3200).toString("base64") } });
    playing = "nexus-" + ++sequence;
    send("mark", { mark: { name: playing } });
  }
  async function respond(audio) {
    busy = true;
    try {
      const said = await voice.transcribe(audio, cancel.signal);
      if (!said) {
        await play("I didn't catch that. Please say it again.");
        return;
      }
      const messages = [...history.slice(-6), { role: "user", content: said }];
      const result = await voice.answer(messages, cancel.signal);
      await play(result || "I wasn't able to answer that. Please try again.");
      if (result) history.splice(0, history.length, ...messages, { role: "assistant", content: result });
    } catch {
      if (!cancel.signal.aborted) close(1011);
    } finally {
      busy = false;
    }
  }
  socket.on("error", cleanup);
  socket.on("close", cleanup);
  socket.on("message", (wire, binary) => {
    if (closed) return;
    let message;
    try {
      if (binary) throw Error();
      message = JSON.parse(wire.toString());
      if (!message || typeof message !== "object") throw Error();
    } catch {
      close(1008);
      return;
    }
    if (!stream) {
      if (message.event === "connected") return;
      const start = message.start;
      const format = start?.mediaFormat;
      if (message.event !== "start" || !id.test(start?.streamSid || "") ||
          format?.encoding !== "audio/x-mulaw" || format.sampleRate !== sampleRate ||
          format.channels !== 1 || !control.claimStream(start)) {
        close(1008);
        return;
      }
      stream = start.streamSid;
      clearTimeout(begin);
      busy = true;
      void play("This is Nexus. How can I help?")
        .catch(() => { if (!cancel.signal.aborted) close(1011); })
        .finally(() => { busy = false; });
      return;
    }
    if (message.streamSid !== stream) return;
    if (message.event === "stop") close(1000);
    if (message.event === "mark" && message.mark?.name === playing) playing = undefined;
    if (message.event !== "media" || message.media?.track !== "inbound" || busy || playing || closed)
      return;
    const payload = message.media.payload;
    if (typeof payload !== "string" || payload.length > 2560 || !base64.test(payload)) {
      close(1008);
      return;
    }
    const bytes = Buffer.from(payload, "base64");
    if (bytes.length < 1 || bytes.length > 1920) { close(1008); return; }
    if (hasVoice(bytes)) {
      voiced += bytes.length;
      quiet = 0;
    } else {
      if (!parts.length) return;
      quiet += bytes.length;
    }
    parts.push(bytes);
    size += bytes.length;
    if (quiet < quietTail && size < maxTurn) return;
    const audio = voiced >= 1600 ? Buffer.concat(parts, size - quiet) : null;
    parts = [];
    size = voiced = quiet = 0;
    if (audio) void respond(audio);
  });
}
