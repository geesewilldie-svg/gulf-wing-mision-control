import { parse, type DefaultTreeAdapterMap } from "parse5";
import type { PageSourceReport } from "../page-source-report";
type Node = DefaultTreeAdapterMap["node"];
const NODE_LIMIT = 20000;
function children(node: Node): Node[] {
  // Template contents are inert and deliberately excluded from this inventory.
  return "childNodes" in node ? node.childNodes : [];
}
function textContent(node: Node, max: number): string {
  const pending = [node];
  let result = "",
    visited = 0;
  while (pending.length && result.length < max && visited++ < NODE_LIMIT) {
    const current = pending.pop()!;
    if (
      "tagName" in current &&
      ["script", "style", "template"].includes(current.tagName)
    )
      continue;
    if ("value" in current)
      result += current.value.slice(0, max - result.length);
    else pending.push(...children(current).slice().reverse());
  }
  return result.replace(/\s+/g, " ").trim().slice(0, max);
}
/** Source inventory only: no DOM/browser, URL resolution, fetch, or model. */
export function pageSourceReport(
  source: string,
  mediaType: string,
): PageSourceReport {
  if (Buffer.byteLength(source, "utf8") > 256 * 1024)
    throw Error("Source exceeds report limit");
  const result: PageSourceReport = {
    kind: mediaType === "text/html" ? "html" : "plain-text",
    title: null,
    description: null,
    headings: [],
    links: 0,
    scripts: 0,
    images: 0,
    forms: 0,
    scannedNodes: 0,
    truncated: false,
  };
  if (mediaType === "text/plain") return result;
  if (mediaType !== "text/html") throw Error("Unsupported report media type");
  const pending: Node[] = [parse(source, { scriptingEnabled: false })];
  while (pending.length && result.scannedNodes < NODE_LIMIT) {
    const node = pending.pop()!;
    result.scannedNodes++;
    if ("tagName" in node) {
      const tag = node.tagName;
      if (tag === "title" && result.title === null)
        result.title = textContent(node, 300) || null;
      if (
        tag === "meta" &&
        result.description === null &&
        node.attrs.some(
          (a) => a.name === "name" && a.value.toLowerCase() === "description",
        )
      )
        result.description =
          node.attrs
            .find((a) => a.name === "content")
            ?.value.replace(/\s+/g, " ")
            .trim()
            .slice(0, 600) || null;
      if (/^h[1-6]$/.test(tag) && result.headings.length < 30) {
        const text = textContent(node, 300);
        if (text) result.headings.push({ level: Number(tag[1]), text });
      }
      if (tag === "a" && node.attrs.some((a) => a.name === "href"))
        result.links++;
      if (tag === "script") result.scripts++;
      if (tag === "img") result.images++;
      if (tag === "form") result.forms++;
    }
    pending.push(...children(node).slice().reverse());
  }
  result.truncated = pending.length > 0;
  return result;
}
