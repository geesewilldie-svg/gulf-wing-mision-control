import { test, expect } from "@playwright/test";
import { PassThrough } from "node:stream";
import type { IncomingMessage } from "node:http";
import {
  readReaPageBody,
  REA_PAGE_BYTE_LIMIT,
} from "../lib/server/rea-page-body";
function page(
  headers: Record<string, string> = {
    "content-type": "text/html; charset=utf-8",
  },
  status = 200,
) {
  return Object.assign(new PassThrough(), {
    headers,
    statusCode: status,
    complete: true,
  }) as unknown as IncomingMessage & PassThrough;
}
const signal = () => new AbortController().signal;
test("bounded reader preserves inert UTF-8 markup across split chunks", async () => {
  const res = page();
  const pending = readReaPageBody(res, signal());
  const body = Buffer.from("<script>alert(1)</script>café");
  res.write(body.subarray(0, body.length - 1));
  res.end(body.subarray(body.length - 1));
  expect(await pending).toEqual({
    text: body.toString(),
    bytes: body.length,
    mediaType: "text/html",
  });
  expect(res.destroyed).toBe(true);
});
test("refuses status, compression, unsupported charset/type and oversized declaration before consumption", async () => {
  for (const [headers, status] of [
    [{ "content-type": "text/html" }, 302],
    [{ "content-type": "text/html", "content-encoding": "gzip" }, 200],
    [{ "content-type": "text/html; charset=iso-8859-1" }, 200],
    [{ "content-type": "application/pdf" }, 200],
    [
      {
        "content-type": "text/plain",
        "content-length": String(REA_PAGE_BYTE_LIMIT + 1),
      },
      200,
    ],
  ] as [Record<string, string>, number][]) {
    const res = page(headers, status);
    await expect(readReaPageBody(res, signal())).rejects.toThrow();
    expect(res.destroyed).toBe(true);
    expect(res.readableFlowing).not.toBe(true);
  }
});
test("accepts exact limit and rejects streamed overflow, incomplete length and invalid UTF-8", async () => {
  const exact = page({
    "content-type": "text/plain",
    "content-length": String(REA_PAGE_BYTE_LIMIT),
  });
  exact.end(Buffer.alloc(REA_PAGE_BYTE_LIMIT, 65));
  expect((await readReaPageBody(exact, signal())).bytes).toBe(
    REA_PAGE_BYTE_LIMIT,
  );
  for (const [body, length, complete] of [
    [Buffer.alloc(REA_PAGE_BYTE_LIMIT + 1), undefined, true],
    [Buffer.from("a"), "2", true],
    [Buffer.from([0xff]), undefined, true],
    [Buffer.from("a"), undefined, false],
  ] as [Buffer, string | undefined, boolean][]) {
    const res = page({
      "content-type": "text/plain",
      ...(length ? { "content-length": length } : {}),
    });
    res.complete = complete;
    res.end(body);
    await expect(readReaPageBody(res, signal())).rejects.toThrow();
    expect(res.destroyed).toBe(true);
  }
});
test("cancellation closes a stalled body without returning partial content", async () => {
  const res = page();
  const controller = new AbortController();
  const pending = readReaPageBody(res, controller.signal);
  res.write(Buffer.from("partial"));
  controller.abort();
  await expect(pending).rejects.toThrow();
  expect(res.destroyed).toBe(true);
});

test("five-second deadline destroys a stalled stream", async () => {
  const res = page();
  const started = Date.now();
  await expect(readReaPageBody(res, signal())).rejects.toThrow();
  expect(Date.now() - started).toBeGreaterThanOrEqual(4500);
  expect(Date.now() - started).toBeLessThan(8000);
  expect(res.destroyed).toBe(true);
});
