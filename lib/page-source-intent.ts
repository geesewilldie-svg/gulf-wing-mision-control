import { reviewReaTarget } from "./rea-target-review";
export function pageSourceIntent(
  query: string,
): { url: string } | { help: true } | null {
  const text = query
    .trim()
    .replace(/^(?:hey\s+)?nexus[, ]+/i, "")
    .replace(/^please\s+/i, "");
  if (!/^inspect page source(?:\s|$)/i.test(text)) return null;
  const match = /^inspect page source\s+(https:\/\/\S+)$/i.exec(text);
  if (!match) return { help: true };
  try {
    return { url: reviewReaTarget(match[1]).url };
  } catch {
    return { help: true };
  }
}
