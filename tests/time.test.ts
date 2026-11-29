import { describe, it, expect } from "vitest";
import { formatDate, formatDateTime } from "../src/lib/time";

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
