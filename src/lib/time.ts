// The parent dashboard shows every date and time in one fixed zone, whatever device it is viewed on.
export const DISPLAY_ZONE = "America/Vancouver";
export const DISPLAY_ZONE_LABEL = "Vancouver time";

/** For example "Nov 23, 07:30 p.m." */
export const formatDateTime = (ms: number) => new Date(ms).toLocaleString("en-CA", { timeZone: DISPLAY_ZONE, month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
/** For example "07:30 p.m." */
export const formatTime = (ms: number) => new Date(ms).toLocaleTimeString("en-CA", { timeZone: DISPLAY_ZONE, hour: "2-digit", minute: "2-digit" });
/** For example "2026-11-23" */
export const formatDate = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: DISPLAY_ZONE });

/** The calendar day in Vancouver, as "2026-11-23". Days for the streak are counted on this clock, not the server's. */
export const dayKey = (ms: number) => formatDate(ms);
/** The day before a "yyyy-mm-dd" day. Plain calendar arithmetic, no time zone involved. */
export function prevDay(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) - 86_400_000).toISOString().slice(0, 10);
}
/** Days in a row with a session, ending today, or yesterday if she has not done today's yet. */
export function countStreak(days: Iterable<string>, today: string): number {
  const set = new Set(days);
  let n = 0;
  for (let d = set.has(today) ? today : prevDay(today); set.has(d); d = prevDay(d)) n++;
  return n;
}
