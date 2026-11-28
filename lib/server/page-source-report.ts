import { reviewReaTarget } from "../rea-target-review";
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
/** Source inventory only: no DOM/browser, fetch, or model. */
export function pageSourceReport(
  source: string,
  mediaType: string,
  targetUrl?: string,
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
  const candidates: { href: string; label: string }[] = [];
  let baseDeclared = false;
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
      if (tag === "base" && node.attrs.some((a) => a.name === "href"))
        baseDeclared = true;
      if (tag === "a" && candidates.length < 200) {
        const href = node.attrs.find((a) => a.name === "href")?.value;
        if (href) candidates.push({ href, label: textContent(node, 120) });
      }
      if (tag === "script") result.scripts++;
      if (tag === "img") result.images++;
      if (tag === "form") result.forms++;
    }
    pending.push(...children(node).slice().reverse());
  }
  result.truncated = pending.length > 0;
  if (targetUrl) {
    const target = reviewReaTarget(targetUrl);
    result.linkTargets = [];
    const seen = new Set<string>();
    for (const candidate of candidates) {
      if (result.linkTargets.length >= 20) break;
      if (
        candidate.href.length > 2000 ||
        /[\s\\\x00-\x1f\x7f]/.test(candidate.href)
      )
        continue;
      // A declared base or partial scan makes relative-link interpretation ambiguous.
      if (
        (baseDeclared || result.truncated) &&
        !/^https:\/\//i.test(candidate.href)
      )
        continue;
      try {
        const linked = reviewReaTarget(
          new URL(candidate.href, target.url).href,
        );
        if (seen.has(linked.url)) continue;
        seen.add(linked.url);
        result.linkTargets.push({
          url: linked.url,
          label: candidate.label || linked.hostname,
          relation:
            linked.origin === target.origin ? "same-origin" : "other-origin",
        });
      } catch {
        /* Unsupported/secret-bearing/local links are not offered. */
      }
    }
  }
  return result;
}
