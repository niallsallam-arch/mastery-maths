import { describe, it, expect } from "vitest";
import { formatDate, formatDateTime, dayKey, prevDay, countStreak } from "../src/lib/time";

describe("dashboard dates", () => {
  // British Columbia stopped changing its clocks in 2026 and now stays on UTC−7 all year.
  // 03:30 UTC on 24 November 2026 is 8:30 in the evening of 23 November in Vancouver.
  const winter = Date.UTC(2026, 10, 24, 3, 30);
  // 02:15 UTC on 2 July 2026 is 7:15 in the evening of 1 July in Vancouver.
  const summer = Date.UTC(2026, 6, 2, 2, 15);

  it("shows Vancouver time, not the viewer's or the server's", () => {
    for (const tz of ["UTC", "Asia/Dubai", "Europe/London", "America/Vancouver"]) {
      process.env.TZ = tz;
      expect(formatDateTime(winter)).toMatch(/Nov\.? 23/);
      expect(formatDateTime(winter)).toMatch(/0?8:30 p\.m\./);
      expect(formatDate(winter)).toBe("2026-11-23");
      expect(formatDateTime(summer)).toMatch(/Jul\.? 1\b/);
      expect(formatDateTime(summer)).toMatch(/0?7:15 p\.m\./);
      expect(formatDate(summer)).toBe("2026-07-01");
    }
  });
});

describe("day streak", () => {
  it("steps back a calendar day, across months and years", () => {
    expect(prevDay("2026-11-23")).toBe("2026-11-22");
    expect(prevDay("2026-03-01")).toBe("2026-02-28");
    expect(prevDay("2027-01-01")).toBe("2026-12-31");
  });
  it("counts days in Vancouver, not on the server's clock", () => {
    // 7 pm Monday and 3 pm Tuesday in Vancouver fall on the same UTC day (Tuesday). They are two Vancouver days.
    const monEvening = Date.UTC(2026, 10, 24, 2, 0), tueAfternoon = Date.UTC(2026, 10, 24, 22, 0);
    expect(dayKey(monEvening)).toBe("2026-11-23");
    expect(dayKey(tueAfternoon)).toBe("2026-11-24");
    expect(countStreak([dayKey(monEvening), dayKey(tueAfternoon)], "2026-11-24")).toBe(2);
  });
  it("runs back from today, or from yesterday if today is not done yet", () => {
    const days = ["2026-11-20", "2026-11-21", "2026-11-22"];
    expect(countStreak(days, "2026-11-22")).toBe(3);
    expect(countStreak(days, "2026-11-23")).toBe(3); // today not done yet, streak still alive
    expect(countStreak(days, "2026-11-24")).toBe(0); // a full day missed
    expect(countStreak(["2026-11-18", "2026-11-20"], "2026-11-20")).toBe(1); // a gap ends it
    expect(countStreak([], "2026-11-20")).toBe(0);
  });
});
