import type { IncomingMessage } from "node:http";

export const REA_PAGE_BYTE_LIMIT = 256 * 1024;

/** Internal only: call after pinned TLS/peer and response-header acceptance.
 * This reader never requests a URL, decompresses content, or executes markup.
 */
export async function readReaPageBody(
  response: IncomingMessage,
  signal: AbortSignal,
): Promise<{ text: string; bytes: number; mediaType: string }> {
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(5000)]);
  const abort = () => response.destroy(new Error("Page reading cancelled"));
  try {
    bounded.throwIfAborted();
    if (response.statusCode !== 200) throw Error("Page status refused");
    const encoding = response.headers["content-encoding"];
    if (encoding !== undefined && encoding !== "identity")
      throw Error("Encoded page refused");
    const rawType = response.headers["content-type"];
    if (typeof rawType !== "string" || rawType.length > 200)
      throw Error("Page media type refused");
    const match =
      /^(text\/html|text\/plain)(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?\s*$/i.exec(
        rawType,
      );
    if (!match) throw Error("Page media type refused");
    const declared = response.headers["content-length"];
    if (
      declared !== undefined &&
      (typeof declared !== "string" ||
        !/^\d{1,16}$/.test(declared) ||
        !Number.isSafeInteger(Number(declared)) ||
        Number(declared) > REA_PAGE_BYTE_LIMIT)
    )
      throw Error("Page size refused");
    bounded.addEventListener("abort", abort, { once: true });
    // Close the small registration race before starting stream consumption.
    bounded.throwIfAborted();
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of response) {
      bounded.throwIfAborted();
      if (!Buffer.isBuffer(chunk)) throw Error("Unexpected page chunk");
      bytes += chunk.length;
      if (bytes > REA_PAGE_BYTE_LIMIT) throw Error("Page size refused");
      chunks.push(chunk);
    }
    bounded.throwIfAborted();
    if (
      !response.complete ||
      (declared !== undefined && Number(declared) !== bytes)
    )
      throw Error("Incomplete page refused");
    const text = new TextDecoder("utf-8", { fatal: true }).decode(
      Buffer.concat(chunks, bytes),
    );
    return { text, bytes, mediaType: match[1].toLowerCase() };
  } finally {
    bounded.removeEventListener("abort", abort);
    response.destroy();
  }
}
