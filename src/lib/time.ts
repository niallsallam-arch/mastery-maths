// The parent dashboard shows every date and time in one fixed zone, whatever device it is viewed on.
export const DISPLAY_ZONE = "America/Vancouver";
export const DISPLAY_ZONE_LABEL = "Vancouver time";

/** For example "Nov 23, 07:30 p.m." */
export const formatDateTime = (ms: number) => new Date(ms).toLocaleString("en-CA", { timeZone: DISPLAY_ZONE, month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
/** For example "2026-11-23" */
export const formatDate = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: DISPLAY_ZONE });
