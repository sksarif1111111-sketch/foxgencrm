import { describe, expect, it } from "vitest";
import { announcementCountdown, announcementPreview, nextAnnouncementAt } from "./announcements";

describe("announcement limits and presentation", () => {
  it("blocks another send for exactly 24 hours after the last successful broadcast", () => {
    const sent = "2026-12-02T12:00:00.000Z";
    expect(nextAnnouncementAt(sent, Date.parse("2026-12-03T09:28:00.000Z"))).toBe(
      "2026-12-03T12:00:00.000Z",
    );
    expect(nextAnnouncementAt(sent, Date.parse("2026-12-03T12:00:00.000Z"))).toBeNull();
  });

  it("ignores missing or invalid last-send timestamps", () => {
    expect(nextAnnouncementAt(null)).toBeNull();
    expect(nextAnnouncementAt("not-a-date")).toBeNull();
  });

  it("shows the remaining hours and minutes without going below zero", () => {
    const now = Date.parse("2026-12-02T12:00:00.000Z");
    expect(announcementCountdown("2026-12-03T02:32:00.000Z", now)).toBe("14h 32m");
    expect(announcementCountdown("2026-12-01T12:00:00.000Z", now)).toBe("0h 0m");
  });

  it("limits history previews to the first 50 characters", () => {
    expect(announcementPreview(`  ${"a".repeat(60)}  `)).toBe(`${"a".repeat(50)}…`);
    expect(announcementPreview("Short update")).toBe("Short update");
  });
});
