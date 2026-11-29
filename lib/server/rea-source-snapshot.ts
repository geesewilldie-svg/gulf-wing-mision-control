import { parse, type DefaultTreeAdapterMap } from "parse5";
type Node = DefaultTreeAdapterMap["node"];
const MAX_BYTES = 128 * 1024,
  MAX_NODES = 20000,
  MAX_DEPTH = 64;
const allowed = new Set([
  "p",
  "div",
  "span",
  "section",
  "article",
  "main",
  "header",
  "footer",
  "nav",
  "aside",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "blockquote",
  "pre",
  "code",
  "strong",
  "em",
  "b",
  "i",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "th",
  "td",
  "caption",
  "br",
  "hr",
]);
const omitted = new Set([
  "head",
  "script",
  "style",
  "template",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "svg",
  "math",
  "form",
  "input",
  "textarea",
  "select",
  "button",
  "audio",
  "video",
  "canvas",
  "noscript",
]);
const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** A bounded inert fragment; never an original-page renderer or a trust decision. */
export function reaSourceSnapshot(source: string, mediaType: string) {
  if (Buffer.byteLength(source, "utf8") > 256 * 1024)
    throw Error("Snapshot source exceeds limit");
  if (!["text/html", "text/plain"].includes(mediaType))
    throw Error("Unsupported snapshot source");
  const output: string[] = [],
    closes: string[] = [];
  let bytes = 0,
    reserved = 0,
    visited = 0,
    truncated = false;
  const appendText = (value: string) => {
    let part = "";
    for (const char of value.replace(
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,
      "",
    )) {
      const escaped = escape(char),
        size = Buffer.byteLength(escaped, "utf8");
      if (bytes + size + reserved > MAX_BYTES) {
        truncated = true;
        break;
      }
      part += escaped;
      bytes += size;
    }
    output.push(part);
  };
  if (mediaType === "text/plain") {
    output.push("<pre>");
    bytes = 5;
    reserved = 6;
    appendText(source);
    output.push("</pre>");
    bytes += 6;
    return { html: output.join(""), bytes, visitedNodes: 0, truncated };
  }
  const tasks: ({ node: Node; depth: number } | { close: string })[] = [
    { node: parse(source, { scriptingEnabled: false }), depth: 0 },
  ];
  while (tasks.length && !truncated) {
    const task = tasks.pop()!;
    if ("close" in task) {
      output.push(task.close);
      bytes += Buffer.byteLength(task.close);
      reserved -= Buffer.byteLength(task.close);
      closes.pop();
      continue;
    }
    if (++visited > MAX_NODES) {
      visited = MAX_NODES;
      truncated = true;
      break;
    }
    const node = task.node;
    if ("tagName" in node && omitted.has(node.tagName)) continue;
    if ("value" in node) {
      appendText(node.value);
      continue;
    }
    if (task.depth > MAX_DEPTH) {
      truncated = true;
      break;
    }
    if ("tagName" in node && allowed.has(node.tagName)) {
      const open = "<" + node.tagName + ">",
        close = ["br", "hr"].includes(node.tagName)
          ? ""
          : "</" + node.tagName + ">";
      if (bytes + reserved + open.length + close.length > MAX_BYTES) {
        truncated = true;
        break;
      }
      output.push(open);
      bytes += open.length;
      if (close) {
        closes.push(close);
        reserved += close.length;
        tasks.push({ close });
      }
    }
    if ("childNodes" in node)
      for (let i = node.childNodes.length - 1; i >= 0; i--)
        tasks.push({ node: node.childNodes[i], depth: task.depth + 1 });
  }
  while (closes.length) {
    const close = closes.pop()!;
    output.push(close);
    bytes += close.length;
  }
  return { html: output.join(""), bytes, visitedNodes: visited, truncated };
}
