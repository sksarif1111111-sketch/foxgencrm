import { describe, expect, it, vi } from "vitest";
import {
  handleStoreSync,
  hashStoreKey,
  hasSubmittedPaymentProof,
  isNewerStoreVersion,
  paymentProofPushMessage,
  STORE_ENTITIES,
  SyncSchema,
} from "./store-sync";

const key = `fgcrm_${"a".repeat(64)}`;
const order = {
  entity: "orders",
  external_id: "order-100",
  name: "Digital product",
  status: "paid",
  amount: 24,
  currency: "USD",
  updated_at: "2026-11-09T21:00:00Z",
  data: { quantity: 2 },
};
function request(body: unknown, credential = key) {
  return new Request("https://crm.example/api/public/store/sync", {
    method: "POST",
    headers: { Authorization: `Bearer ${credential}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("tracking-only store sync", () => {
  it("imports all requested store information categories", () => {
    for (const entity of STORE_ENTITIES)
      expect(SyncSchema.parse({ records: [{ ...order, entity }] }).records[0]?.entity).toBe(entity);
  });
  it("rejects unauthenticated writes before ingestion", async () => {
    const ingest = vi.fn();
    const authorize = vi.fn().mockResolvedValue(null);
    expect(
      (await handleStoreSync(request({ records: [order] }, "wrong"), { authorize, ingest })).status,
    ).toBe(401);
    expect(ingest).not.toHaveBeenCalled();
    expect(authorize).not.toHaveBeenCalled();
  });
  it("rejects revoked or disabled keys", async () => {
    const ingest = vi.fn();
    expect(
      (
        await handleStoreSync(request({ records: [order] }), {
          authorize: async () => null,
          ingest,
        })
      ).status,
    ).toBe(401);
    expect(ingest).not.toHaveBeenCalled();
  });
  it("stores records without initiating supplier delivery", async () => {
    const ingest = vi.fn().mockResolvedValue(1);
    const authorize = vi.fn().mockResolvedValue("foxgen");
    const response = await handleStoreSync(request({ records: [order] }), { authorize, ingest });
    expect(await response.json()).toEqual({ ok: true, received: 1, changed: 1 });
    expect(authorize).toHaveBeenCalledWith(await hashStoreKey(key));
    expect(ingest).toHaveBeenCalledWith("foxgen", { records: [order] });
  });
  it("rejects duplicate entities in a batch", () => {
    expect(SyncSchema.safeParse({ records: [order, order] }).success).toBe(false);
  });
  it("requires a source timestamp to prevent stale overwrites", () => {
    expect(SyncSchema.safeParse({ records: [{ ...order, updated_at: "" }] }).success).toBe(false);
  });
  it("bounds batches to 100 records", () => {
    expect(
      SyncSchema.safeParse({
        records: Array.from({ length: 101 }, (_, i) => ({ ...order, external_id: `${i}` })),
      }).success,
    ).toBe(false);
  });
  it("requires at least one record and rejects unknown top-level fields", () => {
    expect(SyncSchema.safeParse({ records: [] }).success).toBe(false);
    expect(SyncSchema.safeParse({ records: [order], unexpected: true }).success).toBe(false);
  });
  it("rejects non-JSON media types and bodies over 256 KB", async () => {
    const ingest = vi.fn();
    const authorize = vi.fn().mockResolvedValue("foxgen");
    const wrongType = new Request("https://crm.example/api/public/store/sync", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "text/application/json" },
      body: JSON.stringify({ records: [order] }),
    });
    expect((await handleStoreSync(wrongType, { authorize, ingest })).status).toBe(415);
    const oversized = request({
      records: [{ ...order, data: { padding: "x".repeat(256 * 1024) } }],
    });
    expect((await handleStoreSync(oversized, { authorize, ingest })).status).toBe(413);
    expect(ingest).not.toHaveBeenCalled();
  });
  it("returns retryable 503 responses for authorization or ingestion failures", async () => {
    const ingest = vi.fn().mockRejectedValue(new Error("private database detail"));
    expect(
      (
        await handleStoreSync(request({ records: [order] }), {
          authorize: async () => "foxgen",
          ingest,
        })
      ).status,
    ).toBe(503);
    expect(
      (
        await handleStoreSync(request({ records: [order] }), {
          authorize: async () => {
            throw new Error("private database detail");
          },
          ingest,
        })
      ).status,
    ).toBe(503);
  });
  it("accepts only strictly newer Store versions", () => {
    expect(isNewerStoreVersion("2026-12-01T10:01:00Z", "2026-12-01T10:00:00Z")).toBe(true);
    expect(isNewerStoreVersion("2026-12-01T10:00:00Z", "2026-12-01T10:00:00Z")).toBe(false);
    expect(isNewerStoreVersion("2026-12-01T09:59:00Z", "2026-12-01T10:00:00Z")).toBe(false);
    expect(isNewerStoreVersion("2026-12-01T10:00:00Z", null)).toBe(true);
  });
  it("rejects delivery credentials, secret keys and screenshot bytes before ingestion", () => {
    for (const data of [
      { fields: { password: "private" } },
      { apiKey: "private" },
      { screenshot_base64: "aGVsbG8=" },
      { items: [{ license_key: "private" }] },
    ]) {
      expect(SyncSchema.safeParse({ records: [{ ...order, data }] }).success).toBe(false);
    }
    expect(
      SyncSchema.safeParse({
        records: [{ ...order, data: { payment_reference: "123456", has_payment_proof: true } }],
      }).success,
    ).toBe(true);
  });
  it("notifies only for explicit proof and keeps customer/order details out of push text", () => {
    expect(hasSubmittedPaymentProof({ data: { has_payment_proof: true } })).toBe(true);
    expect(hasSubmittedPaymentProof({ data: { payment_status: "paid" } })).toBe(false);
    const message = paymentProofPushMessage(1);
    expect(message).toEqual({
      title: "Payment proof received",
      body: "A Store order is waiting for approval.",
    });
    expect(JSON.stringify(message)).not.toContain("FG-001058");
    expect(JSON.stringify(message)).not.toContain("customer");
  });
});
