import { reviewReaTarget } from "./rea-target-review";
export function offlineSourceIntent(
  query: string,
): { url: string } | { help: true } | null {
  const text = query
    .trim()
    .replace(/^(?:hey\s+)?nexus[, ]+/i, "")
    .replace(/^please\s+/i, "");
  if (!/^inspect offline snapshot(?:\s|$)/i.test(text)) return null;
  const match = /^inspect offline snapshot\s+(https:\/\/\S+)$/i.exec(text);
  if (!match) return { help: true };
  try {
    return { url: reviewReaTarget(match[1]).url };
  } catch {
    return { help: true };
  }
}
