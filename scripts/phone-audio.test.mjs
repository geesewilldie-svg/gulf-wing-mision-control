import { test } from "node:test";
import assert from "node:assert/strict";
import { phoneToTranscriptionWav, speechWavToPhone } from "./phone-audio.mjs";

test("decodes standard mu-law endpoints and emits 16 kHz mono PCM", () => {
  const wav = phoneToTranscriptionWav(Buffer.from([0xff, 0x7f, 0x80, 0x00]));
  assert.equal(wav.readUInt32LE(24), 16_000);
  assert.equal(wav.readUInt16LE(22), 1);
  assert.equal(wav.readUInt32LE(40), 16);
  assert.deepEqual(
    [44, 48, 52, 56].map((offset) => wav.readInt16LE(offset)),
    [0, 0, 32124, -32124],
  );
});

test("encodes known PCM samples and preserves the duration of a voice turn", () => {
  const wav = phoneToTranscriptionWav(Buffer.alloc(800, 0xff));
  for (let i = 44; i < 48; i += 2) wav.writeInt16LE(32124, i);
  for (let i = 48; i < 52; i += 2) wav.writeInt16LE(-32124, i);
  const phone = speechWavToPhone(wav);
  assert.equal(phone.length, 800);
  assert.deepEqual([...phone.subarray(0, 3)], [0x80, 0x00, 0xff]);
});

test("rejects corrupt, non-PCM, oversized, and truncated audio", () => {
  assert.throws(() => phoneToTranscriptionWav(Buffer.alloc(240_001)));
  assert.throws(() => phoneToTranscriptionWav(Buffer.alloc(0)));
  const wave = phoneToTranscriptionWav(Buffer.alloc(2, 0xff));
  assert.throws(() => speechWavToPhone(wave.subarray(0, -1)));
  wave.writeUInt16LE(2, 22);
  assert.throws(() => speechWavToPhone(wave), /mono/);
  wave.writeUInt16LE(1, 22);
  wave.writeUInt32LE(128, 40);
  assert.throws(() => speechWavToPhone(wave), /Truncated/);
});
