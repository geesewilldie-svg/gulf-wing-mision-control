import { Buffer } from "node:buffer";

const phoneRate = 8_000;
const transcriptionRate = 16_000;
const maxSeconds = 30;
const bias = 0x84;

function encodeSample(sample) {
  const sign = sample < 0 ? 0x80 : 0;
  const magnitude = Math.min(Math.abs(sample), 32635) + bias;
  const exponent = Math.max(0, 24 - Math.clz32(magnitude));
  const mantissa = (magnitude >> (exponent + 3)) & 0x0f;
  return ~(sign | (exponent << 4) | mantissa) & 0xff;
}

function decodeSample(byte) {
  const code = ~byte & 0xff;
  const magnitude = (((code & 0x0f) << 3) + bias) << ((code >> 4) & 7);
  return code & 0x80 ? bias - magnitude : magnitude - bias;
}

function readSpeechWav(wav) {
  if (
    !Buffer.isBuffer(wav) || wav.length < 44 || wav.length > 3_000_000 ||
    wav.toString("ascii", 0, 4) !== "RIFF" ||
    wav.readUInt32LE(4) !== wav.length - 8 ||
    wav.toString("ascii", 8, 12) !== "WAVE"
  ) throw Error("Expected a bounded RIFF WAV file.");

  let rate;
  let data;
  for (let offset = 12; offset < wav.length;) {
    if (offset + 8 > wav.length) throw Error("Truncated WAV chunk.");
    const tag = wav.toString("ascii", offset, offset + 4);
    const length = wav.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + length;
    offset = end + (length % 2);
    if (offset > wav.length) throw Error("Truncated WAV chunk.");
    if (tag === "fmt ") {
      if (rate !== undefined || length < 16 ||
          wav.readUInt16LE(start) !== 1 || wav.readUInt16LE(start + 2) !== 1 ||
          wav.readUInt16LE(start + 12) !== 2 || wav.readUInt16LE(start + 14) !== 16)
        throw Error("Expected mono, 16-bit PCM speech.");
      rate = wav.readUInt32LE(start + 4);
      if (rate < phoneRate || rate > 48_000 || wav.readUInt32LE(start + 8) !== rate * 2)
        throw Error("Unsupported WAV sample rate.");
    } else if (tag === "data") {
      if (data) throw Error("Duplicate WAV data chunk.");
      data = wav.subarray(start, end);
    }
  }
  if (!rate || !data || !data.length || data.length % 2 ||
      data.length / 2 > rate * maxSeconds)
    throw Error("Missing, incomplete, or oversized WAV speech.");
  return { rate, data };
}

// Average each phone-sample interval before quantization to limit aliasing.
export function speechWavToPhone(wav) {
  const { rate, data } = readSpeechWav(wav);
  const count = data.length / 2;
  const phone = Buffer.alloc(Math.ceil((count * phoneRate) / rate));
  for (let i = 0; i < phone.length; i++) {
    const start = (i * rate) / phoneRate;
    const end = Math.min(((i + 1) * rate) / phoneRate, count);
    let total = 0;
    for (let index = Math.floor(start); index < end; index++) {
      const weight = Math.min(index + 1, end) - Math.max(index, start);
      total += data.readInt16LE(index * 2) * weight;
    }
    phone[i] = encodeSample(Math.round(total / (end - start)));
  }
  return phone;
}

export function phoneToTranscriptionWav(phone) {
  if (!Buffer.isBuffer(phone) || !phone.length || phone.length > phoneRate * maxSeconds)
    throw Error("Expected at most 30 seconds of raw G.711 mu-law audio.");
  const length = phone.length * 4;
  const wav = Buffer.alloc(44 + length);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(transcriptionRate, 24);
  wav.writeUInt32LE(transcriptionRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(length, 40);
  for (let i = 0; i < phone.length; i++) {
    const sample = decodeSample(phone[i]);
    const next = i + 1 < phone.length ? decodeSample(phone[i + 1]) : sample;
    wav.writeInt16LE(sample, 44 + 4 * i);
    wav.writeInt16LE(Math.round((sample + next) / 2), 46 + 4 * i);
  }
  return wav;
}
