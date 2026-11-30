import { describe, expect, it } from "vitest";
import { todayStore, orderCoupon } from "./foxgen-today";
import type { FoxgenOrder } from "./foxgen-orders";

const now = new Date(2026, 10, 30, 12).getTime();
const at = new Date(2026, 10, 30, 10).toISOString();
const yesterday = new Date(2026, 10, 29, 10).toISOString();
const row = (
  external_id: string,
  data: FoxgenOrder["data"],
  patch: Partial<FoxgenOrder> = {},
): FoxgenOrder => ({
  external_id,
  data,
  entity: "orders",
  integration_id: "foxgen",
  name: external_id,
  amount: 10,
  currency: "USD",
  status: "delivered",
  source_updated_at: at,
  received_at: at,
  ...patch,
});
describe("phone Today totals", () => {
  it("counts delivery today only from actual completion timestamps", () => {
    expect(
      todayStore(
        [
          row("today", { delivered_at: at }),
          row("yesterday", { delivered_at: yesterday }),
          row("missing", {}),
          row("processing", { delivered_at: at }, { status: "processing" }),
        ],
        [],
        now,
      ).delivered.map((r) => r.external_id),
    ).toEqual(["today"]);
  });
  it("keeps rupees and dollars separate without converting other currencies or mixing native sales", () => {
    expect(
      todayStore(
        [
          row("usd", { delivered_at: at }, { amount: 12 }),
          row("inr", { delivered_at: at }, { amount: 800, currency: "INR" }),
          row("usdt", { delivered_at: at }, { currency: "USDT", amount: 999 }),
          row("native", { delivered_at: at }, { integration_id: "native", amount: 1000 }),
        ],
        [],
        now,
      ).revenue,
    ).toEqual({ INR: 800, USD: 12 });
  });
  it("counts new members including non-buyers using joined dates, never sync time", () => {
    expect(
      todayStore(
        [],
        [
          row("new", { joined_at: at }, { entity: "customers" }),
          row("old", { joined_at: yesterday }, { entity: "customers" }),
          row("missing", {}, { entity: "customers" }),
        ],
        now,
      ).customers.map((r) => r.external_id),
    ).toEqual(["new"]);
  });
  it("keeps approval oldest first and excludes delivered orders", () => {
    expect(
      todayStore(
        [
          row("later", { proof_submitted_at: at }, { status: "under_review" }),
          row("oldest", { proof_submitted_at: yesterday }, { status: "payment_submitted" }),
          row("done", { proof_submitted_at: yesterday, delivered_at: at }),
        ],
        [],
        now,
      ).review.map((r) => r.external_id),
    ).toEqual(["oldest", "later"]);
  });
  it("uses only the imported coupon without inventing an absent coupon", () => {
    expect(orderCoupon({ coupon_code: " SAVE20 " })).toBe("SAVE20");
    expect(orderCoupon({})).toBeNull();
  });
});
