import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { callFoxgenAction } from "./foxgen-actions.server";

const requestId = "c9991bde-8d84-443f-9227-a889e18f6dfd";

describe("Foxy AI Hub Store action boundary", () => {
  beforeEach(() => {
    vi.stubEnv("SHOP_CRM_ACTION_KEY", "test-only-fixture");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it("sends the action to the separate Store API without supplier calls", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetcher);
    expect(
      await callFoxgenAction({ action: "approve", order_id: "FG-001234", request_id: requestId }),
    ).toEqual({
      ok: true,
    });
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://foxyaihub.com/api/public/shop/v1/actions");
    expect(JSON.parse(fetcher.mock.calls[0]?.[1].body)).toEqual({
      action: "approve",
      order_id: "FG-001234",
      send: false,
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[1].headers.Authorization).toBe("Bearer test-only-fixture");
  });
  it("delegates email credential delivery to the Store's exact order, without recipient overrides", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(Response.json({ ok: true, delivery: { email: "sent" } }));
    vi.stubGlobal("fetch", fetcher);
    const orderId = "b9991bde-8d84-443f-9227-a889e18f6dfd";
    expect(
      await callFoxgenAction({ action: "deliver_email", order_id: orderId, request_id: requestId }),
    ).toEqual({
      ok: true,
      delivery: { email: "sent" },
    });
    expect(JSON.parse(fetcher.mock.calls[0]?.[1].body)).toEqual({
      action: "deliver_email",
      order_id: orderId,
    });
    expect(fetcher.mock.calls[0]?.[1].headers.Authorization).toBe("Bearer test-only-fixture");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("forwards combined delivery fields with a stable idempotency header, not in the payload", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        Response.json({ ok: true, delivery: { telegram: "sent" }, password: "must-not-return" }),
      );
    vi.stubGlobal("fetch", fetcher);
    const result = await callFoxgenAction({
      action: "approve_and_deliver",
      order_id: "b9991bde-8d84-443f-9227-a889e18f6dfd",
      fields: {
        account_email: "account@example.test",
        password: "test-password",
        link: "https://example.test/file",
      },
      request_id: "c9991bde-8d84-443f-9227-a889e18f6dfd",
    });
    expect(JSON.parse(fetcher.mock.calls[0]?.[1].body)).toEqual({
      action: "approve_and_deliver",
      order_id: "b9991bde-8d84-443f-9227-a889e18f6dfd",
      fields: {
        account_email: "account@example.test",
        password: "test-password",
        link: "https://example.test/file",
        notes: "Thank you for choosing Foxy AI Hub! Enjoy your purchase.",
      },
    });
    expect(fetcher.mock.calls[0]?.[1].headers["Idempotency-Key"]).toBe(
      "c9991bde-8d84-443f-9227-a889e18f6dfd",
    );
    expect(result).toEqual({ ok: true, delivery: { telegram: "sent" } });
  });
  it("forwards customer messages and wallet adjustments without supplier fulfillment", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetcher);
    await callFoxgenAction({
      action: "message_customer",
      customer_id: "member-id",
      message: "Order update",
      channels: ["telegram", "account"],
      request_id: "request-1",
    });
    await callFoxgenAction({
      action: "adjust_wallet",
      customer_id: "member-id",
      amount_usd: -5,
      reason: "Correction",
      request_id: "request-2",
    });
    expect(JSON.parse(fetcher.mock.calls[0]?.[1].body)).toEqual({
      action: "message_customer",
      customer_id: "member-id",
      message: "Order update",
      channels: ["telegram", "account"],
    });
    expect(JSON.parse(fetcher.mock.calls[1]?.[1].body)).toEqual({
      action: "adjust_wallet",
      customer_id: "member-id",
      amount_usd: -5,
      reason: "Correction",
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("requires SHOP_CRM_ACTION_KEY rather than the previous secret name", async () => {
    vi.stubEnv("SHOP_CRM_ACTION_KEY", "");
    vi.stubEnv("FOXGEN_SHOP_ACTION_KEY", "old-test-fixture");
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect(
      (await callFoxgenAction({ action: "approve", order_id: "FG-001234", request_id: requestId }))
        .ok,
    ).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("does not mistake an unacknowledged response for success", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({})));
    expect(
      (await callFoxgenAction({ action: "approve", order_id: "FG-001234", request_id: requestId }))
        .ok,
    ).toBe(false);
  });
  it("provides a safe authorization error without leaking the response body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("private provider detail", { status: 401 })),
    );
    const result = await callFoxgenAction({
      action: "approve",
      order_id: "FG-001234",
      request_id: requestId,
    });
    expect(result).toEqual({
      ok: false,
      error: "The store did not authorize this action. Check the Store action key.",
    });
  });
  it("does not retry an ambiguous timeout", async () => {
    const fetcher = vi.fn().mockRejectedValue(new Error("timeout"));
    vi.stubGlobal("fetch", fetcher);
    expect(
      (
        await callFoxgenAction({
          action: "deliver_email",
          order_id: "FG-001234",
          request_id: requestId,
        })
      ).ok,
    ).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("maps 4xx Store JSON error codes and real messages accurately", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { ok: false, error: "INSUFFICIENT_BALANCE", message: "Not enough balance" },
            { status: 400 },
          ),
        ),
    );
    expect(
      await callFoxgenAction({
        action: "adjust_wallet",
        customer_id: "member-id",
        amount_usd: -50,
        reason: "Deduction",
        request_id: "req-1",
      }),
    ).toMatchObject({
      ok: false,
      code: "INSUFFICIENT_BALANCE",
      error: "Wallet balance is too low",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json(
          {
            ok: false,
            error: "DELIVERY_FAILED",
            message: "Could not deliver order",
            delivery: { telegram: "bot_blocked", email: "no_email" },
          },
          { status: 422 },
        ),
      ),
    );
    expect(
      await callFoxgenAction({ action: "approve", order_id: "FG-001234", request_id: requestId }),
    ).toMatchObject({
      ok: false,
      code: "DELIVERY_FAILED",
      delivery: { telegram: "bot_blocked", email: "no_email" },
      error: "Delivery failed (Telegram: bot blocked · Email: no email)",
    });

    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { ok: false, error: "REQUEST_IN_PROGRESS", message: "Already running" },
            { status: 409 },
          ),
        ),
    );
    expect(
      await callFoxgenAction({ action: "approve", order_id: "FG-001234", request_id: requestId }),
    ).toMatchObject({
      ok: false,
      code: "REQUEST_IN_PROGRESS",
      error: "Still processing, wait a moment",
    });

    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { ok: false, error: "ORDER_STATE_CONFLICT", message: "Order already delivered" },
            { status: 409 },
          ),
        ),
    );
    expect(
      await callFoxgenAction({ action: "approve", order_id: "FG-001234", request_id: requestId }),
    ).toMatchObject({
      ok: false,
      code: "ORDER_STATE_CONFLICT",
      error:
        "The Store says this order is already delivered. Refresh to see its latest delivery status.",
    });

    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { ok: false, error: "DUPLICATE_REQUEST", message: "Already processed" },
            { status: 409 },
          ),
        ),
    );
    const otherConflict = await callFoxgenAction({
      action: "approve",
      order_id: "FG-001234",
      request_id: requestId,
    });
    expect(otherConflict).toMatchObject({ ok: false, error: "Already processed" });
    expect(otherConflict.ok ? "" : otherConflict.error.toLowerCase()).not.toContain(
      "order has changed",
    );

    // Also supports body.code when body.error is not a code.
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { ok: false, code: "INSUFFICIENT_BALANCE", message: "Low funds" },
            { status: 400 },
          ),
        ),
    );
    expect(
      await callFoxgenAction({ action: "approve", order_id: "FG-001234", request_id: requestId }),
    ).toMatchObject({
      ok: false,
      code: "INSUFFICIENT_BALANCE",
      error: "Wallet balance is too low",
    });
  });
  it("rejects legacy success-only responses and requires ok:true", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ success: true })));
    const result = await callFoxgenAction({
      action: "approve",
      order_id: "FG-001234",
      request_id: requestId,
    });
    expect(result.ok).toBe(false);
  });
  it("identifies the Store email gate without asking the Telegram buyer to add an email", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json(
          {
            ok: false,
            error: "ORDER_STATE_CONFLICT",
            message: "Order is awaiting_email.",
          },
          { status: 409 },
        ),
      ),
    );
    const result = await callFoxgenAction({
      action: "approve",
      order_id: "FG-001069",
      request_id: requestId,
    });
    expect(result).toMatchObject({
      ok: false,
      code: "ORDER_STATE_CONFLICT",
      error: expect.stringContaining("Store's email requirement must be corrected"),
    });
  });
  it("preserves per-channel failures from a Store server error without repeating delivery", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      Response.json(
        {
          ok: false,
          error: "DELIVERY_FAILED",
          delivery: { telegram: "bot_blocked" },
          password: "private-secret",
        },
        { status: 502 },
      ),
    );
    vi.stubGlobal("fetch", fetcher);
    const result = await callFoxgenAction({
      action: "deliver_telegram",
      order_id: "FG-001069",
      request_id: requestId,
    });
    expect(result).toEqual({
      ok: false,
      code: "DELIVERY_FAILED",
      delivery: { telegram: "bot_blocked" },
      error: "Delivery failed (Telegram: bot blocked)",
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("never follows a redirect with the Store action key", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        new Response(null, { status: 302, headers: { Location: "https://new-store.example/x" } }),
      );
    vi.stubGlobal("fetch", fetcher);
    const result = await callFoxgenAction({
      action: "approve",
      order_id: "FG-001234",
      request_id: requestId,
    });
    expect(result).toMatchObject({
      ok: false,
      error: expect.stringContaining("Store address changed"),
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[1].redirect).toBe("manual");
  });
  it("maps real Store NOT_DELIVERED and UNAUTHORIZED response shapes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json(
          {
            ok: false,
            error: "Delivery failed",
            code: "NOT_DELIVERED",
            message: "No channel accepted delivery",
            delivery: { telegram: "bot_blocked", account: "not_sent" },
          },
          { status: 422 },
        ),
      ),
    );
    expect(
      await callFoxgenAction({ action: "approve", order_id: "FG-001234", request_id: requestId }),
    ).toMatchObject({
      ok: false,
      code: "NOT_DELIVERED",
      delivery: { telegram: "bot_blocked", account: "not_sent" },
      error: "Delivery failed (Telegram: bot blocked · Store account: not sent)",
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ ok: false, error: "Unauthorized", code: "UNAUTHORIZED" }),
        ),
    );
    expect(
      await callFoxgenAction({ action: "approve", order_id: "FG-001234", request_id: requestId }),
    ).toMatchObject({
      ok: false,
      code: "UNAUTHORIZED",
      error: expect.stringContaining("action key"),
    });
  });
  it("uses STORE_BASE_URL when configured and otherwise defaults to foxyaihub.com", async () => {
    vi.stubEnv("STORE_BASE_URL", "https://staging-store.example.com/");
    const fetcher = vi.fn().mockResolvedValue(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetcher);
    expect(
      (await callFoxgenAction({ action: "approve", order_id: "FG-001234", request_id: requestId }))
        .ok,
    ).toBe(true);
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      "https://staging-store.example.com/api/public/shop/v1/actions",
    );
  });
  it("refuses a non-HTTPS STORE_BASE_URL and retains the safe default", async () => {
    vi.stubEnv("STORE_BASE_URL", "http://insecure-store.example.com");
    const fetcher = vi.fn().mockResolvedValue(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetcher);
    await callFoxgenAction({ action: "approve", order_id: "FG-001234", request_id: requestId });
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://foxyaihub.com/api/public/shop/v1/actions");
  });
  it("forwards one idempotent announcement and returns only bounded aggregate counts", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      Response.json({
        ok: true,
        eligible_count: 260,
        sent_count: 245,
        blocked_count: 12,
        failed_count: 3,
        recipients: ["must-not-return"],
      }),
    );
    vi.stubGlobal("fetch", fetcher);
    expect(
      await callFoxgenAction({
        action: "broadcast_announcement",
        message: "Scheduled maintenance at midnight",
        request_id: requestId,
      }),
    ).toEqual({
      ok: true,
      eligible_count: 260,
      sent_count: 245,
      blocked_count: 12,
      failed_count: 3,
    });
    expect(JSON.parse(fetcher.mock.calls[0]?.[1].body)).toEqual({
      action: "broadcast_announcement",
      message: "Scheduled maintenance at midnight",
    });
    expect(fetcher.mock.calls[0]?.[1].headers["Idempotency-Key"]).toBe(requestId);
  });
  it("hides irrelevant Telegram failures for website orders and Email failures for Telegram orders", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json(
          {
            ok: false,
            code: "DELIVERY_FAILED",
            delivery: { telegram: "no telegram", email: "email provider not configured" },
          },
          { status: 422 },
        ),
      ),
    );
    expect(
      await callFoxgenAction(
        { action: "approve", order_id: "FG-001058", request_id: requestId },
        { allowedChannels: ["email", "account"] },
      ),
    ).toMatchObject({
      ok: false,
      code: "DELIVERY_FAILED",
      delivery: { email: "email provider not configured" },
      error: "Delivery failed (Email: email provider not configured)",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json(
          {
            ok: false,
            code: "DELIVERY_FAILED",
            delivery: { telegram: "bot_blocked", email: "no_email" },
          },
          { status: 422 },
        ),
      ),
    );
    expect(
      await callFoxgenAction(
        { action: "approve", order_id: "FG-001069", request_id: requestId },
        { allowedChannels: ["telegram"] },
      ),
    ).toMatchObject({
      ok: false,
      code: "DELIVERY_FAILED",
      delivery: { telegram: "bot_blocked" },
      error: "Delivery failed (Telegram: bot blocked)",
    });
  });

  it("parses the live Store broadcast_announcement dry-run and queued response formats", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          ok: true,
          dry_run: true,
          eligible: 899,
          audience: { total: 950, eligible: 899, opted_out: 20, blocked: 31 },
          broadcasts_enabled: true,
          quiet_hours: false,
        }),
      ),
    );
    expect(
      await callFoxgenAction({
        action: "broadcast_announcement",
        message: "Audience availability check",
        dry_run: true,
        request_id: requestId,
      }),
    ).toEqual({
      ok: true,
      eligible_count: 899,
      blocked_count: 31,
      opted_out_count: 20,
      broadcasts_enabled: true,
      quiet_hours: false,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          ok: true,
          status: "queued",
          campaign_id: "camp-1",
          eligible: 899,
          audience: { total: 950, eligible: 899, opted_out: 20, blocked: 31 },
          quiet_hours: true,
        }),
      ),
    );
    expect(
      await callFoxgenAction({
        action: "broadcast_announcement",
        message: "Flash sale live now",
        request_id: requestId,
      }),
    ).toEqual({
      ok: true,
      status: "queued",
      eligible_count: 899,
      blocked_count: 31,
      opted_out_count: 20,
      quiet_hours: true,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          ok: true,
          status: "sending",
          eligible: 899,
          audience: { total: 950, eligible: 899, opted_out: 20, blocked: 31 },
          quiet_hours: false,
        }),
      ),
    );
    expect(
      await callFoxgenAction({
        action: "broadcast_announcement",
        message: "Global immediate broadcast",
        request_id: requestId,
      }),
    ).toEqual({
      ok: true,
      status: "sending",
      eligible_count: 899,
      blocked_count: 31,
      opted_out_count: 20,
      quiet_hours: false,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          ok: true,
          delivering: true,
          eligible: 899,
        }),
      ),
    );
    expect(
      await callFoxgenAction({
        action: "broadcast_announcement",
        message: "Queued 24/7 broadcast",
        request_id: requestId,
      }),
    ).toEqual({
      ok: true,
      delivering: true,
      eligible_count: 899,
    });
  });
});
