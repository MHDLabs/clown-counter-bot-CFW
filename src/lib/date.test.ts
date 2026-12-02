import { describe, expect, it } from "vitest";

import { localizeDate, TIME_ZONE } from "./date";

describe("timezone-aware dates", () => {
  it("uses the Tehran timezone", () => {
    expect(TIME_ZONE).toBe("Asia/Tehran");
  });

  it("formats dates in Persian using the same timezone", () => {
    expect(localizeDate(new Date("2026-11-22T20:30:00.000Z"))).toContain("۱۴۰۵");
  });
});
