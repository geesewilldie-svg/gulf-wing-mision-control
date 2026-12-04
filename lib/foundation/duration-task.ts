export function durationTaskMinutes(request: string): number | null {
  const match = /^Format task duration: (0|[1-9]\d{0,4}) minutes?$/i.exec(
    request,
  );
  if (!match || match[0] !== request) return null;
  const minutes = Number(match[1]);
  return minutes <= 10080 ? minutes : null;
}
