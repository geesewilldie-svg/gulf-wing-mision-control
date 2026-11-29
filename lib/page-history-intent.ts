export function pageHistoryIntent(query: string): "history" | "help" | null {
  const text = query
    .trim()
    .replace(/^(?:hey\s+)?nexus[, ]+/i, "")
    .replace(/^please\s+/i, "")
    .replace(/[.!?]+$/, "");
  if (/^(?:show|list) (?:my )?saved page observations$/i.test(text))
    return "history";
  return /^(?:show|list) (?:my )?saved page observations(?:\s|$)/i.test(text)
    ? "help"
    : null;
}
