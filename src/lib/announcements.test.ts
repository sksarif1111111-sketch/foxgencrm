import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { AnnouncementInputSchema } from "./announcements";

describe("announcement safeguards without cooldown", () => {
  it("removes time-based and cross-request gates from the database claim while preserving idempotency", () => {
    const sql = readFileSync("drizzle/migrations/0007_remove_announcement_cooldown.sql", "utf8");
    expect(sql).not.toMatch(
      /last_announcement_sent|ANNOUNCEMENT_RATE_LIMIT|interval\s+'|REQUEST_IN_PROGRESS/i,
    );
    expect(sql).toContain("WHERE request_id = _request_id");
    expect(sql).toContain("MESSAGE_CHANGED");
    expect(sql).toContain("pg_advisory_xact_lock");
    expect(sql).toContain("public.has_role(auth.uid()");
  });

  it("keeps the 1000-character maximum and per-request UUID after removing timing limits", () => {
    const request_id = "c9991bde-8d84-443f-9227-a889e18f6dfd";
    expect(
      AnnouncementInputSchema.safeParse({ message: "a".repeat(1000), request_id }).success,
    ).toBe(true);
    expect(
      AnnouncementInputSchema.safeParse({ message: "a".repeat(1001), request_id }).success,
    ).toBe(false);
    expect(
      AnnouncementInputSchema.safeParse({ message: "Hello", request_id: "invalid" }).success,
    ).toBe(false);
  });
});
