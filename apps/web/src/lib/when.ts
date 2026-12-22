/** "21 Dec, 14:05 UTC": every time on screen is UTC and says so. */
export function dayTime(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "time not recorded";
  const day = at.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
  return `${day}, ${time} UTC`;
}

/** "21 Dec 2026", or that there is none. */
export function day(iso: string | null): string {
  const at = new Date(iso ?? "");
  return Number.isNaN(at.getTime()) ? "no date on the page" : at.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

/** "14:05:12", in UTC. Whoever shows it says so beside it. */
export const clock = (at: Date) => at.toISOString().slice(11, 19);
