import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { AnnouncementInputSchema } from "./announcements";

describe("announcement safeguards without cooldown", () => {
  it("removes time-based and cross-request gates from the database claim while preserving idempotency", () => {
    const sql = readFileSync(
      "drizzle/migrations/0008_increase_announcement_max_length_3500.sql",
      "utf8",
    );
    expect(sql).not.toMatch(
      /last_announcement_sent|ANNOUNCEMENT_RATE_LIMIT|interval\s+'|REQUEST_IN_PROGRESS/i,
    );
    expect(sql).toContain("NOT BETWEEN 1 AND 3500");
    expect(sql).toContain("WHERE request_id = _request_id");
    expect(sql).toContain("MESSAGE_CHANGED");
    expect(sql).toContain("pg_advisory_xact_lock");
    expect(sql).toContain("public.has_role(auth.uid()");
  });

  it("allows up to 3500 characters and requires a per-request UUID", () => {
    const request_id = "c9991bde-8d84-443f-9227-a889e18f6dfd";
    expect(
      AnnouncementInputSchema.safeParse({ message: "a".repeat(3500), request_id }).success,
    ).toBe(true);
    expect(
      AnnouncementInputSchema.safeParse({ message: "a".repeat(3501), request_id }).success,
    ).toBe(false);
    expect(
      AnnouncementInputSchema.safeParse({ message: "Hello", request_id: "invalid" }).success,
    ).toBe(false);
  });
});
