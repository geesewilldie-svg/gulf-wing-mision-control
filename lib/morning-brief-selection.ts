export function morningBriefSelection(date: unknown, timezone: unknown) {
  if (
    typeof date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    typeof timezone !== "string" ||
    !timezone ||
    timezone.length > 100
  )
    throw Error("Choose a valid date and IANA timezone.");
  const parsed = new Date(date + "T00:00:00.000Z");
  if (
    !Number.isFinite(parsed.getTime()) ||
    parsed.toISOString().slice(0, 10) !== date
  )
    throw Error("Choose a valid calendar date.");
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone }).format(parsed);
  } catch {
    throw Error("Choose a valid IANA timezone.");
  }
  return { date, timezone };
}
