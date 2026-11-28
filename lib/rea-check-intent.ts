export function reaCheckIntent(
  query: string,
): "preflight" | "protocol" | "browser" | "help" | null {
  const text = query
    .trim()
    .replace(/^(?:hey\s+)?nexus[, ]+/i, "")
    .replace(/^please\s+/i, "")
    .replace(/[.!?]+$/, "");
  if (/^run rea owned browser test$/i.test(text)) return "browser";
  if (/^check rea prerequisites$/i.test(text)) return "preflight";
  if (/^test rea protocol$/i.test(text)) return "protocol";
  return /^(?:check rea prerequisites|test rea protocol|run rea owned browser test)(?:\s|$)/i.test(
    text,
  )
    ? "help"
    : null;
}
